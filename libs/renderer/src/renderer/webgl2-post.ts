import { FOUR, ONE, ZERO } from "@effect-three/core/numbers";
import { Number as EffNumber, Option, Predicate } from "effect";

import {
  collectSceneDrawItems,
  collectShadowPassPlan,
  readSceneFogNode,
  resolveDrawIndexRangeCount,
  resolvePrimitiveDivisor,
  shouldRunShadowPass,
} from "./backend-shared.ts";
import type { SceneDrawItem, ShadowPassEntry } from "./backend-shared.ts";
import { inspectViewportTexNeeds } from "./material-tsl-aliases.ts";
import type { SceneRenderInput } from "./scene-types.ts";
import { resolveCombinedShadowNode, resolveEffectiveShadowBias } from "./shadow-light-hooks.ts";
import type { CustomLightNodeEntry } from "./shadow-light-hooks.ts";
import { bindGlInstanceMatrices, unbindGlInstanceMatrices } from "./webgl2-alloc.ts";
import {
  bindGlProgramUserResources,
  bindGlSceneFramebuffer,
  invokeGlMaterialHooks,
  runTimedGlPass,
} from "./webgl2-quad.ts";
import type { GlBoundSceneTarget, GlPassHelperContext } from "./webgl2-quad.ts";
import type { GlMaterialProgramEntry, GlMaterialProgramReq } from "./webgl2-resources.ts";
import {
  GL_NULL,
  applyMaterialGlState,
  bindGlShadowCameraUniforms,
  resolveGlDepthFunc,
  toGlShadowMatrix,
} from "./webgl2-state.ts";
import type { ActiveGlShadow } from "./webgl2-state.ts";

export { collectCustomLightNodes } from "./shadow-light-hooks.ts";
export type { CustomLightNodeEntry } from "./shadow-light-hooks.ts";
export {
  bindGlProgramUserResources,
  collectEnabledPasses,
  createGlViewportSnapSession,
  finishGlPostAndPresent,
  invokeGlMaterialHooks,
  readGlPixelsOptionalRegion,
  readGlRtPixels,
  resolvePendingGlTimers,
  runGlFullscreenQuad,
  runTimedGlPass,
} from "./webgl2-quad.ts";
export type {
  GlBoundSceneTarget,
  GlPassHelperContext,
  GlViewportSnapSession,
  PendingGlTimerQuery,
} from "./webgl2-quad.ts";

/** @hime5 effect-three.renderer.webgl2-post.shadow-result */
export interface GlShadowRunResult {
  readonly activeShadow: Option.Option<ActiveGlShadow>;
  readonly customShadowNode: ShadowPassEntry["customShadowNode"];
}

/** @hime5 effect-three.renderer.webgl2-post.ready-shadow */
interface ReadyGlShadowEntry {
  readonly entry: ShadowPassEntry;
  readonly active: ActiveGlShadow;
}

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
    shadowCamera: ShadowPassEntry["shadowCamera"];
    width: number;
    height: number;
  }>,
): void => {
  invokeGlMaterialHooks(spec.progEntry, spec.item.material, {
    object: spec.item.sourceObject,
    frameId: ctx.state.getFrameId(),
  });
  ctx.gl.useProgram(spec.progEntry.program);
  applyMaterialGlState(ctx.gl, spec.item.material, spec.item.topology);
  bindGlShadowCameraUniforms(ctx.gl, spec.progEntry.program, {
    modelMatrix: spec.item.modelMatrix,
    lightMatrix: spec.lightMatrix,
    camera: spec.shadowCamera,
    width: spec.width,
    height: spec.height,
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
  spec: Readonly<{
    lightMatrix: ShadowPassEntry["lightShadowMatrix"];
    shadowCamera: ShadowPassEntry["shadowCamera"];
    width: number;
    height: number;
  }>,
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
      ...spec,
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
      drawGlShadowItem(ctx, item, {
        lightMatrix: spec.glMatrix,
        shadowCamera: entry.shadowCamera,
        width: spec.width,
        height: spec.height,
      });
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
    bias: resolveEffectiveShadowBias(entry),
  });
};

const finalizeGlShadowResult = (ready: readonly ReadyGlShadowEntry[]): GlShadowRunResult => {
  const primary = ready[ZERO];
  if (Predicate.isUndefined(primary)) {
    return { activeShadow: Option.none(), customShadowNode: Option.none() };
  }
  const entries: ShadowPassEntry[] = [];
  for (const item of ready) {
    entries.push(item.entry);
  }
  return {
    activeShadow: Option.some(primary.active),
    customShadowNode: resolveCombinedShadowNode(entries),
  };
};

export const runGlShadowPasses = (
  ctx: GlPassHelperContext,
  input: SceneRenderInput,
): GlShadowRunResult => {
  if (!shouldRunShadowPass(ctx.state, input)) {
    return { activeShadow: Option.none(), customShadowNode: Option.none() };
  }
  const ready: ReadyGlShadowEntry[] = [];
  for (const entry of collectShadowPassPlan(input.lights, input.shadowCasters, {
    store: ctx.state.shadowTargets,
    depthMode: "webgl-neg-one-to-one",
  })) {
    const rendered = renderSingleGlShadow(ctx, entry, { input, glMatrix: toGlShadowMatrix(entry) });
    if (Option.isSome(rendered)) {
      ready.push({ entry, active: rendered.value });
    }
  }
  return finalizeGlShadowResult(ready);
};

export const resolveGlMatProgram = (
  ctx: GlPassHelperContext,
  spec: Readonly<{
    item: SceneDrawItem;
    input: SceneRenderInput;
    shadow: GlShadowRunResult;
    customLightNodes: readonly CustomLightNodeEntry[];
    mrtCount: number;
    layout: GlMaterialProgramReq["layout"];
  }>,
): Option.Option<GlMaterialProgramEntry> => {
  let req: GlMaterialProgramReq = {
    material: spec.item.material,
    toneMapping: ctx.state.getToneMapping(),
    layout: spec.layout,
    mrtAttachmentCount: spec.mrtCount,
    hasInstanceMatrix: Predicate.isNotUndefined(spec.item.instanceMatrices),
    hasShadowMap: Option.isSome(spec.shadow.activeShadow),
  };
  const fogNode = readSceneFogNode(spec.input.scene, spec.input.sceneFogNode);
  if (Predicate.isNotUndefined(fogNode)) {
    req = { ...req, sceneFogNode: fogNode };
  }
  if (Option.isSome(spec.shadow.customShadowNode)) {
    req = { ...req, customShadowNode: spec.shadow.customShadowNode.value };
  }
  if (spec.customLightNodes.length > ZERO) {
    req = { ...req, customLightNodes: spec.customLightNodes };
  }
  return ctx.tracker.getMaterialProgram(req);
};

const drawsNeedDefaultViewportTarget = (
  ctx: GlPassHelperContext,
  draws: readonly SceneDrawItem[],
  spec: Readonly<{
    input: SceneRenderInput;
    shadow: GlShadowRunResult;
    customLightNodes: readonly CustomLightNodeEntry[];
  }>,
): boolean => {
  for (const item of draws) {
    const vao = ctx.tracker.getGeometryVao(item.geometry, item.geometryKey);
    if (Option.isSome(vao)) {
      const prog = resolveGlMatProgram(ctx, {
        item,
        ...spec,
        mrtCount: ONE,
        layout: vao.value.schema,
      });
      if (Option.isSome(prog)) {
        const needs = inspectViewportTexNeeds(prog.value.userTextures);
        if (needs.color || needs.depth) {
          return true;
        }
      }
    }
  }
  return false;
};

export const bindFrameSceneTarget = (
  helperCtx: GlPassHelperContext,
  spec: Readonly<{
    size: Readonly<{ width: number; height: number }>;
    draws: readonly SceneDrawItem[];
    input: SceneRenderInput;
    shadow: GlShadowRunResult;
    customLightNodes: readonly CustomLightNodeEntry[];
    hasPost: boolean;
  }>,
): GlBoundSceneTarget => {
  const needsOffscreenViewport =
    Option.isNone(helperCtx.state.getActiveRenderTarget()) &&
    !spec.hasPost &&
    drawsNeedDefaultViewportTarget(helperCtx, spec.draws, {
      input: spec.input,
      shadow: spec.shadow,
      customLightNodes: spec.customLightNodes,
    });
  return bindGlSceneFramebuffer(helperCtx, spec.size, {
    hasPost: spec.hasPost,
    needsOffscreenViewport,
  });
};
