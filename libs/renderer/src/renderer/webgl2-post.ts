import { FOUR, ONE, THREE, ZERO } from "@effect-three/core/numbers";
import { Number as EffNumber, Option, Predicate } from "effect";

import type {
  MaterialDescriptor,
  MaterialInput,
  MrtAttachmentSpec,
  RenderTargetHandle,
} from "#/types.ts";

import {
  collectSceneDrawItems,
  collectShadowPassPlan,
  normalizeMaterialInput,
  resolveDrawIndexRangeCount,
  resolvePrimitiveDivisor,
  shouldRunShadowPass,
} from "./backend-shared.ts";
import type { RendererRuntimeState, SceneDrawItem, ShadowPassEntry } from "./backend-shared.ts";
import type { SceneRenderInput } from "./scene-types.ts";
import { bindGlInstanceMatrices, unbindGlInstanceMatrices } from "./webgl2-alloc.ts";
import { runTimedGlPass } from "./webgl2-programs.ts";
import type { GlExtensions, GlMaterialProgramEntry, GlTimerHost } from "./webgl2-programs.ts";
import type { WebGl2ResourceTracker } from "./webgl2-resources.ts";
import {
  GL_NULL,
  applyGlViewportRect,
  applyMaterialGlState,
  applyMrtAttachmentBlendModes,
  bindGlResolutionUniform,
  bindGlTransformUniforms,
  bindGlUserTextures,
  bindGlUserUniforms,
  resolveGlDepthFunc,
  toGlShadowMatrix,
} from "./webgl2-state.ts";
import type { ActiveGlShadow } from "./webgl2-state.ts";

export { collectEnabledPasses, readGlPixelsOptionalRegion, runGlPostChain } from "./webgl2-fbo.ts";
export { resolvePendingGlTimers, runTimedGlPass } from "./webgl2-programs.ts";
export type { PendingGlTimerQuery } from "./webgl2-programs.ts";

/** @hime5 effect-three.renderer.webgl2-post.ctx */
export interface GlPassHelperContext extends GlTimerHost {
  readonly tracker: WebGl2ResourceTracker;
  readonly state: RendererRuntimeState;
  readonly extensions: GlExtensions;
  readonly getSize: () => Readonly<{ width: number; height: number }>;
  readonly presentToCanvasTarget: () => void;
}

/** @hime5 effect-three.renderer.webgl2-post.shadow-result */
export interface GlShadowRunResult {
  readonly activeShadow: Option.Option<ActiveGlShadow>;
  readonly customShadowNode: ShadowPassEntry["customShadowNode"];
}

export const invokeGlMaterialHooks = (
  entry: GlMaterialProgramEntry,
  material: MaterialDescriptor,
  spec: Readonly<{ object: unknown; frameId: number }>,
): void => {
  for (const upd of entry.onObjectUpdates) {
    upd(spec);
  }
  if (Option.isSome(material.hooks.onBeforeDraw)) {
    material.hooks.onBeforeDraw.value({ object: spec.object, frameId: spec.frameId });
  }
};

export const bindGlProgramUserResources = (
  ctx: GlPassHelperContext,
  entry: GlMaterialProgramEntry,
): void => {
  bindGlUserUniforms(ctx.gl, entry.program, entry.userUniforms);
  bindGlUserTextures(ctx.gl, entry.program, {
    textures: entry.userTextures,
    resolveTexture: (raw) => ctx.tracker.resolveAnyTexture(raw),
    whiteTexture: ctx.tracker.getWhiteTexture(),
  });
};

const drawElementsRange = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{
    mode: number;
    count: number;
    start: number;
    instanceCount: number;
    instanced: boolean;
  }>,
): void => {
  if (spec.instanceCount > ONE || spec.instanced) {
    gl.drawElementsInstanced(
      spec.mode,
      spec.count,
      gl.UNSIGNED_INT,
      spec.start * FOUR,
      spec.instanceCount,
    );
    return;
  }
  gl.drawElements(spec.mode, spec.count, gl.UNSIGNED_INT, spec.start * FOUR);
};

const drawMultiGlSlices = (
  gl: WebGL2RenderingContext,
  item: SceneDrawItem,
  spec: Readonly<{ mode: number; div: number; totalIndices: number; instanced: boolean }>,
): number => {
  let prims = ZERO;
  for (const slice of item.multiRanges ?? []) {
    const count = EffNumber.clamp(spec.totalIndices - slice.start, {
      minimum: ZERO,
      maximum: slice.count,
    });
    drawElementsRange(gl, {
      mode: spec.mode,
      count,
      start: slice.start,
      instanceCount: slice.instanceCount,
      instanced: spec.instanced,
    });
    prims += Math.floor(count / spec.div) * slice.instanceCount;
  }
  return prims;
};

const executeBoundVaoDraw = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{ item: SceneDrawItem; totalIndices: number; instanced: boolean }>,
): number => {
  let mode: number = gl.TRIANGLES;
  if (spec.item.topology === "line-list") {
    mode = gl.LINES;
  }
  const div = resolvePrimitiveDivisor(spec.item.topology);
  if (Predicate.isNotUndefined(spec.item.multiRanges) && spec.item.multiRanges.length > ZERO) {
    return drawMultiGlSlices(gl, spec.item, {
      mode,
      div,
      totalIndices: spec.totalIndices,
      instanced: spec.instanced,
    });
  }
  const count = resolveDrawIndexRangeCount(spec.item, spec.totalIndices);
  drawElementsRange(gl, {
    mode,
    count,
    start: spec.item.indexStart,
    instanceCount: spec.item.instanceCount,
    instanced: spec.instanced,
  });
  return Math.floor(count / div) * spec.item.instanceCount;
};

export const issueGlDraw = (
  gl: WebGL2RenderingContext,
  vao: WebGLVertexArrayObject,
  spec: Readonly<{
    item: SceneDrawItem;
    totalIndices: number;
    instBuffer?: Option.Option<WebGLBuffer>;
  }>,
): number => {
  gl.bindVertexArray(vao);
  let instanced = false;
  if (
    Predicate.isNotUndefined(spec.item.instanceMatrices) &&
    Predicate.isNotUndefined(spec.instBuffer) &&
    Option.isSome(spec.instBuffer)
  ) {
    bindGlInstanceMatrices(gl, spec.instBuffer.value, spec.item.instanceMatrices);
    instanced = true;
  }
  const prims = executeBoundVaoDraw(gl, {
    item: spec.item,
    totalIndices: spec.totalIndices,
    instanced,
  });
  if (instanced) {
    unbindGlInstanceMatrices(gl);
  }
  return prims;
};

const bindAndDrawShadow = (
  ctx: GlPassHelperContext,
  spec: Readonly<{
    item: SceneDrawItem;
    progEntry: GlMaterialProgramEntry;
    vao: WebGLVertexArrayObject;
    totalIndices: number;
    lightMatrix: ShadowPassEntry["lightShadowMatrix"];
  }>,
): void => {
  invokeGlMaterialHooks(spec.progEntry, spec.item.material, {
    object: spec.item.sourceObject,
    frameId: ctx.state.getFrameId(),
  });
  ctx.gl.useProgram(spec.progEntry.program);
  applyMaterialGlState(ctx.gl, spec.item.material, spec.item.topology);
  bindGlTransformUniforms(ctx.gl, spec.progEntry.program, {
    modelMatrix: spec.item.modelMatrix,
    viewProjMatrix: spec.lightMatrix,
  });
  bindGlProgramUserResources(ctx, spec.progEntry);
  issueGlDraw(ctx.gl, spec.vao, {
    item: spec.item,
    totalIndices: spec.totalIndices,
    instBuffer: ctx.tracker.getInstanceMatrixBuffer(),
  });
};

const drawGlShadowItem = (
  ctx: GlPassHelperContext,
  item: SceneDrawItem,
  lightMatrix: ShadowPassEntry["lightShadowMatrix"],
): void => {
  const vao = ctx.tracker.getGeometryVao(item.geometry, item.geometryKey);
  if (Option.isNone(vao)) {
    return;
  }
  const progEntry = ctx.tracker.getShadowProgram(
    item.material,
    vao.value.schema,
    Predicate.isNotUndefined(item.instanceMatrices),
  );
  if (Option.isSome(progEntry)) {
    bindAndDrawShadow(ctx, {
      item,
      progEntry: progEntry.value,
      vao: vao.value.vao,
      totalIndices: vao.value.getIndexCount(),
      lightMatrix,
    });
  }
};

const encodeShadowDepthFbo = (
  ctx: GlPassHelperContext,
  entry: ShadowPassEntry,
  spec: Readonly<{
    framebuffer: WebGLFramebuffer;
    width: number;
    height: number;
    input: SceneRenderInput;
    glMatrix: ShadowPassEntry["lightShadowMatrix"];
  }>,
): void => {
  runTimedGlPass(ctx, { name: "shadow", width: spec.width, height: spec.height }, () => {
    ctx.gl.bindFramebuffer(ctx.gl.FRAMEBUFFER, spec.framebuffer);
    ctx.gl.disable(ctx.gl.SCISSOR_TEST);
    ctx.gl.viewport(ZERO, ZERO, spec.width, spec.height);
    ctx.gl.depthMask(true);
    ctx.gl.clear(ctx.gl.DEPTH_BUFFER_BIT);
    for (const item of collectSceneDrawItems(spec.input, {
      castShadowOnly: true,
      layerMaskOverride: entry.layerMask,
    })) {
      drawGlShadowItem(ctx, item, spec.glMatrix);
    }
    ctx.gl.bindVertexArray(GL_NULL);
  });
};

const resolveShadowCompare = (gl: WebGL2RenderingContext, entry: ShadowPassEntry): number => {
  if (
    Option.isSome(entry.renderTarget.depthTexture) &&
    Option.isSome(entry.renderTarget.depthTexture.value.compareFunction)
  ) {
    return resolveGlDepthFunc(gl, entry.renderTarget.depthTexture.value.compareFunction.value);
  }
  return gl.LEQUAL;
};

const renderSingleGlShadow = (
  ctx: GlPassHelperContext,
  entry: ShadowPassEntry,
  spec: Readonly<{ input: SceneRenderInput; glMatrix: ShadowPassEntry["lightShadowMatrix"] }>,
): Option.Option<ActiveGlShadow> => {
  const rtGl = ctx.tracker.ensureRenderTarget(entry.renderTarget);
  if (Option.isNone(rtGl)) {
    return Option.none();
  }
  if (entry.needsRender) {
    encodeShadowDepthFbo(ctx, entry, {
      framebuffer: rtGl.value.framebuffer,
      width: rtGl.value.width,
      height: rtGl.value.height,
      ...spec,
    });
    entry.markRendered();
  }
  if (Option.isNone(rtGl.value.depthTexture)) {
    return Option.none();
  }
  return Option.some({
    depthTexture: rtGl.value.depthTexture.value,
    lightShadowMatrix: spec.glMatrix,
    compareFunc: resolveShadowCompare(ctx.gl, entry),
    mapWidth: rtGl.value.width,
    mapHeight: rtGl.value.height,
  });
};

export const runGlShadowPasses = (
  ctx: GlPassHelperContext,
  input: SceneRenderInput,
): GlShadowRunResult => {
  if (!shouldRunShadowPass(ctx.state, input)) {
    return { activeShadow: Option.none(), customShadowNode: Option.none() };
  }
  let result: GlShadowRunResult = { activeShadow: Option.none(), customShadowNode: Option.none() };
  for (const entry of collectShadowPassPlan(input.lights, input.shadowCasters, {
    store: ctx.state.shadowTargets,
    depthMode: "webgl-neg-one-to-one",
  })) {
    const rendered = renderSingleGlShadow(ctx, entry, { input, glMatrix: toGlShadowMatrix(entry) });
    if (Option.isNone(result.activeShadow) && Option.isSome(rendered)) {
      result = { activeShadow: rendered, customShadowNode: entry.customShadowNode };
    }
  }
  return result;
};

const setQuadUniform1f = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  spec: Readonly<{ name: string; value: number }>,
): void => {
  const loc = gl.getUniformLocation(program, spec.name);
  if (Predicate.isNotNull(loc)) {
    gl.uniform1f(loc, spec.value);
  }
};

const bindQuadWhiteSampler = (ctx: GlPassHelperContext, program: WebGLProgram): void => {
  const albLoc = ctx.gl.getUniformLocation(program, "uAlbedoMap");
  if (Predicate.isNotNull(albLoc)) {
    ctx.gl.uniform1i(albLoc, ZERO);
  }
  const white = ctx.tracker.getWhiteTexture();
  if (Option.isSome(white)) {
    ctx.gl.activeTexture(ctx.gl.TEXTURE0);
    ctx.gl.bindTexture(ctx.gl.TEXTURE_2D, white.value);
  }
};

const bindQuadBaseUniforms = (
  ctx: GlPassHelperContext,
  program: WebGLProgram,
  spec: Readonly<{
    material: MaterialDescriptor;
    dims: Readonly<{ width: number; height: number }>;
  }>,
): void => {
  const colLoc = ctx.gl.getUniformLocation(program, "uBaseColor");
  if (Predicate.isNotNull(colLoc)) {
    ctx.gl.uniform3f(
      colLoc,
      spec.material.color.red,
      spec.material.color.green,
      spec.material.color.blue,
    );
  }
  setQuadUniform1f(ctx.gl, program, { name: "uOpacity", value: spec.material.opacity });
  setQuadUniform1f(ctx.gl, program, {
    name: "uExposure",
    value: ctx.state.getToneMappingExposure(),
  });
  setQuadUniform1f(ctx.gl, program, { name: "uHasAlbedoMap", value: ZERO });
  bindQuadWhiteSampler(ctx, program);
  bindGlResolutionUniform(ctx.gl, program, spec.dims);
};

const resolveQuadTarget = (
  ctx: GlPassHelperContext,
  target: RenderTargetHandle | null,
): Readonly<{
  fbo: WebGLFramebuffer | null;
  dims: Readonly<{ width: number; height: number }>;
  drawBuffers: readonly number[];
  attachments: readonly MrtAttachmentSpec[];
}> => {
  if (Predicate.isNotNull(target)) {
    const rtGl = ctx.tracker.ensureRenderTarget(target);
    if (Option.isSome(rtGl)) {
      return {
        fbo: rtGl.value.framebuffer,
        dims: { width: rtGl.value.width, height: rtGl.value.height },
        drawBuffers: rtGl.value.drawBuffers,
        attachments: rtGl.value.attachments,
      };
    }
  }
  return { fbo: GL_NULL, dims: ctx.getSize(), drawBuffers: [], attachments: [] };
};

const setupQuadPipelineState = (
  ctx: GlPassHelperContext,
  dest: ReturnType<typeof resolveQuadTarget>,
  material: MaterialDescriptor,
): void => {
  ctx.gl.bindFramebuffer(ctx.gl.FRAMEBUFFER, dest.fbo);
  if (dest.drawBuffers.length > ZERO) {
    ctx.gl.drawBuffers(dest.drawBuffers);
  }
  applyGlViewportRect(ctx.gl, ctx.state.getActiveViewport(), dest.dims);
  applyMaterialGlState(ctx.gl, {
    ...material,
    depthTest: false,
    depthWrite: false,
    side: "double",
  });
  applyMrtAttachmentBlendModes(ctx.gl, ctx.extensions.drawBuffersIndexed, {
    material,
    attachments: dest.attachments,
  });
};

const drawFsQuadPass = (
  ctx: GlPassHelperContext,
  spec: Readonly<{
    dest: ReturnType<typeof resolveQuadTarget>;
    material: MaterialDescriptor;
    progEntry: GlMaterialProgramEntry;
    fsVao: WebGLVertexArrayObject;
  }>,
): void => {
  setupQuadPipelineState(ctx, spec.dest, spec.material);
  ctx.gl.useProgram(spec.progEntry.program);
  bindQuadBaseUniforms(ctx, spec.progEntry.program, {
    material: spec.material,
    dims: spec.dest.dims,
  });
  bindGlProgramUserResources(ctx, spec.progEntry);
  ctx.gl.bindVertexArray(spec.fsVao);
  ctx.gl.drawArrays(ctx.gl.TRIANGLES, ZERO, THREE);
  ctx.gl.bindVertexArray(GL_NULL);
};

export const runGlFullscreenQuad = (
  ctx: GlPassHelperContext,
  target: RenderTargetHandle | null,
  materialInput: MaterialInput,
): void => {
  const fsVao = ctx.tracker.getFullscreenVao();
  const dest = resolveQuadTarget(ctx, target);
  const material = normalizeMaterialInput(materialInput);
  const progEntry = ctx.tracker.getMaterialProgram({
    material,
    toneMapping: ctx.state.getToneMapping(),
    layout: { key: "", extras: [] },
    mrtAttachmentCount: Math.max(ONE, dest.drawBuffers.length),
    fullscreenQuad: true,
  });
  if (Option.isNone(fsVao) || Option.isNone(progEntry)) {
    return;
  }
  invokeGlMaterialHooks(progEntry.value, material, {
    object: materialInput,
    frameId: ctx.state.getFrameId(),
  });
  runTimedGlPass(
    ctx,
    { name: "fullscreen-quad", width: dest.dims.width, height: dest.dims.height },
    () => {
      drawFsQuadPass(ctx, { dest, material, progEntry: progEntry.value, fsVao: fsVao.value });
    },
  );
  if (Predicate.isNull(target)) {
    ctx.presentToCanvasTarget();
  }
};
