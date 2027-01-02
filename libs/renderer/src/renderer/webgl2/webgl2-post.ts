import { LONE_ITEM, NOTHING, NO_ITEMS, WORD_BYTES } from "@effect-three/numbers";
import { Number as EffNumber, Option, Predicate } from "effect";

import { collectSceneDrawItems } from "#/renderer/scene-collect/index.ts";
import type { SceneDrawItem, SceneRenderInput } from "#/renderer/scene-input/index.ts";
import { planShadows, sceneNodesFor, shadowCasterMaterial } from "#/renderer/shadow/index.ts";
import type { CustomLightNodeEntry, ShadowPassEntry } from "#/renderer/shadow/index.ts";
import { readsViewport } from "#/renderer/viewport-textures.ts";

import { bindGlInstanceMatrices, unbindGlInstanceMatrices } from "./webgl2-instance-matrices.ts";
import {
  NO_SURROUNDINGS,
  PLAIN_OUTPUT,
  bindGlProgramUserResources,
  bindGlSceneFramebuffer,
  invokeGlMaterialHooks,
  runGlFullscreenQuad,
  runTimedGlPass,
} from "./webgl2-quad.ts";
import type { GlBoundSceneTarget, GlPassHelperContext } from "./webgl2-quad.ts";
import type { GlMaterialProgramEntry, GlMaterialProgramReq } from "./webgl2-resources.ts";
import {
  GL_NULL,
  applyDrawGlState,
  closeClipDistances,
  openClipDistances,
  bindGlShadowCameraUniforms,
  countPrimitives,
  openGlWrites,
  resolveDrawIndexRangeCount,
} from "./webgl2-state.ts";

export {
  bindGlProgramUserResources,
  finishGlPostAndPresent,
  invokeGlMaterialHooks,
  readGlRtPixels,
  resolvePendingGlTimers,
  runGlFullscreenQuad,
  runTimedGlPass,
} from "./webgl2-quad.ts";
export { collectCustomLightNodes } from "#/renderer/shadow/index.ts";
export { readGlPixelsOptionalRegion } from "./textures/index.ts";
export { collectEnabledPasses } from "./webgl2-fbo.ts";
export {
  collectSceneDrawItems,
  countDrawItemInstances,
  resolveAlbedoTexture,
  sceneViews,
} from "#/renderer/scene-collect/index.ts";
export { createGlViewportSnapSession } from "./webgl2-viewport-copy.ts";
export {
  activeSamples,
  createRendererRuntimeState,
  makeTrackedTextureOps,
  packSceneLights,
} from "#/renderer/frame-state/index.ts";
export { copyGlFrameToTexture } from "./webgl2-frame-copy.ts";
export { writeGlCubeFace } from "./webgl2-cube-face.ts";
export type { CustomLightNodeEntry } from "#/renderer/shadow/index.ts";
export type { GlBoundSceneTarget } from "./webgl2-scene-bind.ts";
export type { GlPassHelperContext, PendingGlTimerQuery } from "./webgl2-quad.ts";
export type { GlViewportSnapSession } from "./webgl2-viewport-copy.ts";
export type { PackedLights, RendererRuntimeState } from "#/renderer/frame-state/index.ts";
export type { SceneView } from "#/renderer/scene-collect/index.ts";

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
  if (spec.instanceCount > LONE_ITEM || spec.instanced) {
    gl.drawElementsInstanced(
      spec.mode,
      spec.count,
      gl.UNSIGNED_INT,
      spec.start * WORD_BYTES,
      spec.instanceCount,
    );
    return;
  }
  gl.drawElements(spec.mode, spec.count, gl.UNSIGNED_INT, spec.start * WORD_BYTES);
};

const drawMultiGlSlices = (
  gl: WebGL2RenderingContext,
  item: SceneDrawItem,
  spec: Readonly<{ mode: number; totalIndices: number; instanced: boolean }>,
): number => {
  let prims = 0;
  for (const slice of item.multiRanges ?? []) {
    const count = EffNumber.clamp(spec.totalIndices - slice.start, {
      minimum: 0,
      maximum: slice.count,
    });
    drawElementsRange(gl, {
      mode: spec.mode,
      count,
      start: slice.start,
      instanceCount: slice.instanceCount,
      instanced: spec.instanced,
    });
    prims += countPrimitives(item.topology, count) * slice.instanceCount;
  }
  return prims;
};

/** @hime5 effect-three.renderer.webgl2-post.modes */
const GL_MODES = {
  "triangle-list": "TRIANGLES",
  "line-list": "LINES",
  "line-strip": "LINE_STRIP",
  "point-list": "POINTS",
} as const;

const drawBoundVao = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{ item: SceneDrawItem; totalIndices: number; instanced: boolean }>,
): number => {
  const mode = gl[GL_MODES[spec.item.topology]];
  if (Predicate.isNotUndefined(spec.item.multiRanges) && spec.item.multiRanges.length > NO_ITEMS) {
    return drawMultiGlSlices(gl, spec.item, {
      mode,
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
  return countPrimitives(spec.item.topology, count) * spec.item.instanceCount;
};

const executeBoundVaoDraw = (
  gl: WebGL2RenderingContext,
  spec: Parameters<typeof drawBoundVao>[1],
): number => {
  openClipDistances(gl, spec.item.material);
  const primitives = drawBoundVao(gl, spec);
  closeClipDistances(gl, spec.item.material);
  return primitives;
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
    shadowCamera: ShadowPassEntry["shadowCamera"];
    casters: ShadowPassEntry["casters"];
    width: number;
    height: number;
  }>,
): void => {
  invokeGlMaterialHooks(spec.progEntry, spec.item.material, {
    object: spec.item.sourceObject,
    frameId: ctx.state.getFrameId(),
  });
  ctx.gl.useProgram(spec.progEntry.program);
  applyDrawGlState(ctx.gl, spec.item, shadowCasterMaterial(spec.item.material, spec.casters));
  bindGlShadowCameraUniforms(ctx.gl, spec.progEntry.program, {
    material: spec.item.material,
    modelMatrix: spec.item.modelMatrix,
    camera: spec.shadowCamera,
    width: spec.width,
    height: spec.height,
  });
  bindGlProgramUserResources(ctx, spec.progEntry, NO_SURROUNDINGS);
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
    shadowCamera: ShadowPassEntry["shadowCamera"];
    casters: ShadowPassEntry["casters"];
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

const attachShadowFace = (
  { gl, tracker }: GlPassHelperContext,
  { face, renderTarget }: ShadowPassEntry,
): void => {
  const depthTexture = tracker
    .ensureRenderTarget(renderTarget)
    .pipe(Option.flatMap((target) => target.depthTexture));
  if (Option.isSome(face) && Option.isSome(depthTexture)) {
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.TEXTURE_CUBE_MAP_POSITIVE_X + face.value,
      depthTexture.value,
      NOTHING,
    );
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
  }>,
): void => {
  runTimedGlPass(ctx, { name: "shadow", width: spec.width, height: spec.height }, () => {
    ctx.gl.bindFramebuffer(ctx.gl.FRAMEBUFFER, spec.framebuffer);
    ctx.gl.disable(ctx.gl.SCISSOR_TEST);
    ctx.gl.viewport(NOTHING, NOTHING, spec.width, spec.height);
    attachShadowFace(ctx, entry);
    openGlWrites(ctx.gl);
    ctx.gl.clear(ctx.gl.DEPTH_BUFFER_BIT);
    for (const item of collectSceneDrawItems(
      { ...spec.input, camera: entry.shadowCamera },
      {
        casters: entry.casters,
        layerMaskOverride: entry.layerMask,
      },
    )) {
      drawGlShadowItem(ctx, item, {
        shadowCamera: entry.shadowCamera,
        casters: entry.casters,
        width: spec.width,
        height: spec.height,
      });
    }
    ctx.gl.bindVertexArray(GL_NULL);
  });
};

const renderSingleGlShadow = (
  ctx: GlPassHelperContext,
  entry: ShadowPassEntry,
  input: SceneRenderInput,
): void => {
  const rtGl = ctx.tracker.ensureRenderTarget(entry.renderTarget);
  if (Option.isNone(rtGl) || !entry.needsRender) {
    return;
  }
  encodeShadowDepthFbo(ctx, entry, {
    framebuffer: rtGl.value.framebuffer,
    width: rtGl.value.width,
    height: rtGl.value.height,
    input,
  });
  for (const { target, material } of entry.blurPasses) {
    runGlFullscreenQuad(ctx, target, material);
  }
  entry.markRendered();
};

export const runGlShadowPasses = (
  ctx: GlPassHelperContext,
  input: SceneRenderInput,
): readonly CustomLightNodeEntry[] => {
  const { entries, lightNodes } = planShadows(ctx.state, input, "top-first");
  for (const entry of entries) {
    renderSingleGlShadow(ctx, entry, input);
  }
  return lightNodes;
};

export const resolveGlMatProgram = (
  ctx: GlPassHelperContext,
  spec: Readonly<{
    item: SceneDrawItem;
    input: SceneRenderInput;
    shadowNodes: readonly CustomLightNodeEntry[];
    customLightNodes: readonly CustomLightNodeEntry[];
    outputs: GlBoundSceneTarget["outputs"];
    layout: GlMaterialProgramReq["layout"];
  }>,
): Option.Option<GlMaterialProgramEntry> =>
  ctx.tracker.getMaterialProgram({
    material: spec.item.material,
    toneMapping: ctx.state.getToneMapping(),
    layout: spec.layout,
    outputs: spec.outputs,
    hasInstanceMatrix: Predicate.isNotUndefined(spec.item.instanceMatrices),
    ...sceneNodesFor(spec, ctx.state.liveFog),
  });

const drawsNeedDefaultViewportTarget = (
  ctx: GlPassHelperContext,
  draws: readonly SceneDrawItem[],
  spec: Readonly<{
    input: SceneRenderInput;
    shadowNodes: readonly CustomLightNodeEntry[];
    customLightNodes: readonly CustomLightNodeEntry[];
  }>,
): boolean => {
  for (const item of draws) {
    const vao = ctx.tracker.getGeometryVao(item.geometry, item.geometryKey);
    if (Option.isSome(vao)) {
      const prog = resolveGlMatProgram(ctx, {
        item,
        ...spec,
        outputs: PLAIN_OUTPUT,
        layout: vao.value.schema,
      });
      if (Option.isSome(prog)) {
        const isReading = readsViewport(prog.value.userTextures);
        if (isReading) {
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
    shadowNodes: readonly CustomLightNodeEntry[];
    customLightNodes: readonly CustomLightNodeEntry[];
    hasPost: boolean;
  }>,
): GlBoundSceneTarget => {
  const needsOffscreenViewport =
    Option.isNone(helperCtx.state.getActiveRenderTarget()) &&
    !spec.hasPost &&
    drawsNeedDefaultViewportTarget(helperCtx, spec.draws, {
      input: spec.input,
      shadowNodes: spec.shadowNodes,
      customLightNodes: spec.customLightNodes,
    });
  return bindGlSceneFramebuffer(helperCtx, spec.size, {
    hasPost: spec.hasPost,
    needsOffscreenViewport,
  });
};
