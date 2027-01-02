import { FOUR, ONE, ZERO } from "@effect-three/core/numbers";
import { Number as EffNumber, Option, Predicate } from "effect";

import {
  collectSceneDrawItems,
  planShadows,
  resolveDrawIndexRangeCount,
  countPrimitives,
} from "./backend-shared.ts";
import type { SceneDrawItem, ShadowPassEntry } from "./backend-shared.ts";
import type { SceneRenderInput } from "./scene-types.ts";
import { sceneNodesFor, shadowCasterMaterial } from "./shadow-light-hooks.ts";
import type { CustomLightNodeEntry } from "./shadow-light-hooks.ts";
import { readsViewport } from "./viewport-textures.ts";
import { bindGlInstanceMatrices, unbindGlInstanceMatrices } from "./webgl2-alloc.ts";
import {
  NO_SURROUNDINGS,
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
  bindGlShadowCameraUniforms,
  applyDrawGlState,
  openGlWrites,
} from "./webgl2-state.ts";

export { writeGlCubeFace } from "./webgl2-cube-face.ts";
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
  spec: Readonly<{ mode: number; totalIndices: number; instanced: boolean }>,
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

const executeBoundVaoDraw = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{ item: SceneDrawItem; totalIndices: number; instanced: boolean }>,
): number => {
  const mode = gl[GL_MODES[spec.item.topology]];
  if (Predicate.isNotUndefined(spec.item.multiRanges) && spec.item.multiRanges.length > ZERO) {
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
      ZERO,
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
    ctx.gl.viewport(ZERO, ZERO, spec.width, spec.height);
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
    mrtCount: number;
    layout: GlMaterialProgramReq["layout"];
  }>,
): Option.Option<GlMaterialProgramEntry> =>
  ctx.tracker.getMaterialProgram({
    material: spec.item.material,
    toneMapping: ctx.state.getToneMapping(),
    layout: spec.layout,
    mrtAttachmentCount: spec.mrtCount,
    hasInstanceMatrix: Predicate.isNotUndefined(spec.item.instanceMatrices),
    ...sceneNodesFor(spec),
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
        mrtCount: ONE,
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
