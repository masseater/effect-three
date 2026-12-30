import { ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { Effect, Option, Predicate } from "effect";
import type { Fiber, Scope } from "effect";

import type { MrtAttachmentSpec } from "#/types.ts";

import {
  blitCanvasToTarget,
  collectSceneDrawItems,
  countDrawItemInstances,
  createRendererRuntimeState,
  makeBackendService,
  makeTrackedTextureOps,
  noopDispatchCompute,
  normalizeCameraInput,
  packSceneLights,
  readSceneFogNode,
  resolveAlbedoTexture,
  resolveClearRgbaTuple,
  syncCanvasPixelDimensions,
} from "./backend-shared.ts";
import type { PackedLights, RendererRuntimeState, SceneDrawItem } from "./backend-shared.ts";
import { createHeadlessRendererService } from "./headless-backend.ts";
import { combineFlags } from "./scene-types.ts";
import type {
  CanvasSurface,
  CanvasTargetHandle,
  GpuRendererService,
  RendererConfig,
  RendererError,
  SceneRenderInput,
} from "./scene-types.ts";
import {
  acquireGlCanvas,
  acquireGlContext,
  compileGlShaderSource,
  readGlBackendInfo,
  subscribeGlDeviceLost,
} from "./webgl2-acquire.ts";
import type { GlExtensions } from "./webgl2-acquire.ts";
import {
  bindGlProgramUserResources,
  bindGlSceneFramebuffer,
  collectCustomLightNodes,
  collectEnabledPasses,
  finishGlPostAndPresent,
  invokeGlMaterialHooks,
  issueGlDraw,
  readGlPixelsOptionalRegion,
  readGlRtPixels,
  resolvePendingGlTimers,
  runGlFullscreenQuad,
  runGlShadowPasses,
  runTimedGlPass,
} from "./webgl2-post.ts";
import type {
  CustomLightNodeEntry,
  GlBoundSceneTarget,
  GlPassHelperContext,
  GlShadowRunResult,
  PendingGlTimerQuery,
} from "./webgl2-post.ts";
import { createWebGl2Tracker } from "./webgl2-resources.ts";
import type {
  GlMaterialProgramEntry,
  GlMaterialProgramReq,
  WebGl2ResourceTracker,
} from "./webgl2-resources.ts";
import {
  GL_NULL,
  applyGlViewportRect,
  applyMaterialGlState,
  applyMrtAttachmentBlendModes,
  bindGlLightUniforms,
  bindGlMaterialUniforms,
  bindGlShadowUniforms,
  computeGlViewProj,
} from "./webgl2-state.ts";

/** @hime5 effect-three.renderer.webgl2.draw-ctx */
interface GlRenderContext {
  readonly gl: WebGL2RenderingContext;
  readonly canvas: HTMLCanvasElement | OffscreenCanvas | CanvasSurface;
  readonly tracker: WebGl2ResourceTracker;
  readonly state: RendererRuntimeState;
  readonly extensions: GlExtensions;
  readonly pushTimer: (item: PendingGlTimerQuery) => void;
  readonly drainTimers: () => readonly PendingGlTimerQuery[];
  readonly fallbackWidth: number;
  readonly fallbackHeight: number;
  readonly getActiveCanvasTarget: () => Option.Option<CanvasTargetHandle>;
  readonly setActiveCanvasTarget: (next: Option.Option<CanvasTargetHandle>) => void;
}

/** @hime5 effect-three.renderer.webgl2.scene-frame */
interface GlSceneFrame {
  readonly helperCtx: GlPassHelperContext;
  readonly input: SceneRenderInput;
  readonly camera: ReturnType<typeof normalizeCameraInput>["state"];
  readonly viewProj: ReturnType<typeof computeGlViewProj>;
  readonly lights: PackedLights;
  readonly customLightNodes: readonly CustomLightNodeEntry[];
  readonly shadow: GlShadowRunResult;
  readonly mrtCount: number;
  readonly attachments: readonly MrtAttachmentSpec[];
  readonly size: Readonly<{ width: number; height: number }>;
}

const presentToActiveCanvasTarget = (ctx: GlRenderContext): void => {
  const active = ctx.getActiveCanvasTarget();
  if (Option.isSome(active)) {
    blitCanvasToTarget(ctx.canvas, active.value.domElement, {
      width: ctx.fallbackWidth,
      height: ctx.fallbackHeight,
    });
  }
};

const currentGlSize = (ctx: GlRenderContext): Readonly<{ width: number; height: number }> => {
  const activeRt = ctx.state.getActiveRenderTarget();
  if (Option.isSome(activeRt)) {
    return { width: activeRt.value.width, height: activeRt.value.height };
  }
  if (Option.isSome(ctx.getActiveCanvasTarget())) {
    return ctx.state.drawingBufferSize();
  }
  return {
    width: Math.max(
      ONE,
      Math.trunc(ctx.canvas.width || ctx.gl.drawingBufferWidth || ctx.fallbackWidth),
    ),
    height: Math.max(
      ONE,
      Math.trunc(ctx.canvas.height || ctx.gl.drawingBufferHeight || ctx.fallbackHeight),
    ),
  };
};

const bindAlbedoTexture = (
  ctx: GlRenderContext,
  input: SceneRenderInput,
  materialId: string,
): number => {
  const texDesc = resolveAlbedoTexture(input.textures, materialId);
  ctx.gl.activeTexture(ctx.gl.TEXTURE0);
  const glTex = texDesc.pipe(Option.flatMap((desc) => ctx.tracker.getTexture(desc)));
  if (Option.isSome(glTex)) {
    ctx.gl.bindTexture(ctx.gl.TEXTURE_2D, glTex.value);
    return ONE;
  }
  const fallback = ctx.tracker.getWhiteTexture();
  if (Option.isSome(fallback)) {
    ctx.gl.bindTexture(ctx.gl.TEXTURE_2D, fallback.value);
  }
  return ZERO;
};

const resolveGlMatProgram = (
  ctx: GlRenderContext,
  spec: Readonly<{
    item: SceneDrawItem;
    frame: GlSceneFrame;
    layout: GlMaterialProgramReq["layout"];
  }>,
): Option.Option<GlMaterialProgramEntry> => {
  let req: GlMaterialProgramReq = {
    material: spec.item.material,
    toneMapping: ctx.state.getToneMapping(),
    layout: spec.layout,
    mrtAttachmentCount: spec.frame.mrtCount,
    hasInstanceMatrix: Predicate.isNotUndefined(spec.item.instanceMatrices),
    hasShadowMap: Option.isSome(spec.frame.shadow.activeShadow),
  };
  const fogNode = readSceneFogNode(spec.frame.input.scene, spec.frame.input.sceneFogNode);
  if (Predicate.isNotUndefined(fogNode)) {
    req = { ...req, sceneFogNode: fogNode };
  }
  if (Option.isSome(spec.frame.shadow.customShadowNode)) {
    req = { ...req, customShadowNode: spec.frame.shadow.customShadowNode.value };
  }
  if (spec.frame.customLightNodes.length > ZERO) {
    req = { ...req, customLightNodes: spec.frame.customLightNodes };
  }
  return ctx.tracker.getMaterialProgram(req);
};

const bindAndIssueGlItem = (
  ctx: GlRenderContext,
  item: SceneDrawItem,
  spec: Readonly<{
    progEntry: GlMaterialProgramEntry;
    vao: WebGLVertexArrayObject;
    indexCount: number;
    frame: GlSceneFrame;
  }>,
): number => {
  ctx.gl.useProgram(spec.progEntry.program);
  applyMaterialGlState(ctx.gl, item.material, item.topology);
  applyMrtAttachmentBlendModes(ctx.gl, ctx.extensions.drawBuffersIndexed, {
    material: item.material,
    attachments: spec.frame.attachments,
  });
  bindGlMaterialUniforms(ctx.gl, {
    program: spec.progEntry.program,
    modelMatrix: item.modelMatrix,
    viewProjMatrix: spec.frame.viewProj,
    material: item.material,
    camera: spec.frame.camera,
    exposure: ctx.state.getToneMappingExposure(),
    hasAlbedoMap: bindAlbedoTexture(ctx, spec.frame.input, item.material.id),
    resolution: [spec.frame.size.width, spec.frame.size.height],
  });
  bindGlLightUniforms(ctx.gl, spec.progEntry.program, spec.frame.lights);
  bindGlShadowUniforms(ctx.gl, spec.progEntry.program, spec.frame.shadow.activeShadow);
  bindGlProgramUserResources(spec.frame.helperCtx, spec.progEntry);
  return issueGlDraw(ctx.gl, spec.vao, {
    item,
    totalIndices: spec.indexCount,
    instBuffer: ctx.tracker.getInstanceMatrixBuffer(),
  });
};

const drawSingleGlItem = (
  ctx: GlRenderContext,
  item: SceneDrawItem,
  frame: GlSceneFrame,
): number => {
  const vaoEntry = ctx.tracker.getGeometryVao(item.geometry, item.geometryKey);
  if (Option.isNone(vaoEntry)) {
    return ZERO;
  }
  const progEntry = resolveGlMatProgram(ctx, { item, frame, layout: vaoEntry.value.schema });
  if (Option.isNone(progEntry)) {
    return ZERO;
  }
  invokeGlMaterialHooks(progEntry.value, item.material, {
    object: item.sourceObject,
    frameId: ctx.state.getFrameId(),
  });
  return bindAndIssueGlItem(ctx, item, {
    progEntry: progEntry.value,
    vao: vaoEntry.value.vao,
    indexCount: vaoEntry.value.getIndexCount(),
    frame,
  });
};

const makePassHelperCtx = (ctx: GlRenderContext): GlPassHelperContext => ({
  gl: ctx.gl,
  tracker: ctx.tracker,
  state: ctx.state,
  extensions: ctx.extensions,
  timerQuery: ctx.extensions.timerQuery,
  pushTimer: ctx.pushTimer,
  drainTimers: ctx.drainTimers,
  getSize: () => currentGlSize(ctx),
  presentToCanvasTarget: (): void => {
    presentToActiveCanvasTarget(ctx);
  },
});

const drawGlScenePass = (
  ctx: GlRenderContext,
  draws: readonly SceneDrawItem[],
  frame: GlSceneFrame,
): number => {
  const clear = resolveClearRgbaTuple(ctx.state, frame.input);
  applyGlViewportRect(ctx.gl, ctx.state.getActiveViewport(), frame.size);
  ctx.gl.clearColor(clear[ZERO], clear[ONE], clear[TWO], clear[THREE]);
  ctx.gl.depthMask(true);
  ctx.gl.clear(combineFlags([ctx.gl.COLOR_BUFFER_BIT, ctx.gl.DEPTH_BUFFER_BIT]));
  let total = ZERO;
  for (const item of draws) {
    total += drawSingleGlItem(ctx, item, frame);
  }
  ctx.gl.bindVertexArray(GL_NULL);
  return total;
};

const buildGlSceneFrame = (
  helperCtx: GlPassHelperContext,
  spec: Readonly<{
    input: SceneRenderInput;
    shadow: GlShadowRunResult;
    bound: GlBoundSceneTarget;
    size: Readonly<{ width: number; height: number }>;
  }>,
): GlSceneFrame => {
  const camera = normalizeCameraInput(spec.input.camera, spec.input.cameraLayers).state;
  return {
    helperCtx,
    input: spec.input,
    camera,
    viewProj: computeGlViewProj(camera),
    lights: packSceneLights(spec.input.lights),
    customLightNodes: collectCustomLightNodes(spec.input.lights),
    shadow: spec.shadow,
    mrtCount: spec.bound.mrtCount,
    attachments: spec.bound.attachments,
    size: spec.size,
  };
};

const executeGlFrame = (
  ctx: GlRenderContext,
  input: SceneRenderInput,
): Readonly<{ drawCalls: number; triangles: number; instances: number }> => {
  ctx.tracker.sweepDisposed();
  const helperCtx = makePassHelperCtx(ctx);
  const shadow = runGlShadowPasses(helperCtx, input);
  const enabledPasses = collectEnabledPasses(input);
  const size = currentGlSize(ctx);
  const bound = bindGlSceneFramebuffer(helperCtx, size, enabledPasses.length > ZERO);
  const draws = collectSceneDrawItems(input);
  const triangles = runTimedGlPass(
    helperCtx,
    { name: "scene", width: size.width, height: size.height },
    () => drawGlScenePass(ctx, draws, buildGlSceneFrame(helperCtx, { input, shadow, bound, size })),
  );
  finishGlPostAndPresent(helperCtx, { bound, enabledPasses, size });
  return { drawCalls: draws.length, triangles, instances: countDrawItemInstances(draws) };
};

const makeWebGl2Service = (ctx: GlRenderContext): Effect.Effect<GpuRendererService> => {
  const helperCtx = makePassHelperCtx(ctx);
  return makeBackendService({
    backend: "webgl2",
    state: ctx.state,
    renderScene: (input) => Effect.sync(() => executeGlFrame(ctx, input)),
    readPixels: (region) =>
      Effect.sync(() =>
        readGlPixelsOptionalRegion(
          ctx.gl,
          { fbo: GL_NULL, ...currentGlSize(ctx), format: "rgba8unorm" },
          region,
        ),
      ),
    readRenderTargetPixels: (target, region) =>
      Effect.sync(() => readGlRtPixels(helperCtx, target, region)),
    dispatchCompute: noopDispatchCompute,
    compileAsync: (shaderSource: string): Effect.Effect<Fiber.Fiber<number>> =>
      Effect.forkChild(Effect.sync(() => compileGlShaderSource(ctx.gl, shaderSource))),
    ...makeTrackedTextureOps(ctx.tracker, ctx.state),
    renderFullscreenQuad: (target, material) =>
      Effect.sync(() => {
        runGlFullscreenQuad(helperCtx, target, material);
      }),
    resolvePassTimings: Effect.sync(() => {
      resolvePendingGlTimers(helperCtx);
    }),
    getBackendInfo: () => readGlBackendInfo(ctx.gl),
    waitForGpuIdle: Effect.sync(() => {
      ctx.gl.finish();
    }),
    onDeviceLost: (handler) => subscribeGlDeviceLost(ctx.canvas, handler),
    onResize: (width, height, pixelRatio) => {
      syncCanvasPixelDimensions(ctx.canvas, {
        width: Math.round(width * pixelRatio),
        height: Math.round(height * pixelRatio),
      });
    },
    onCanvasTargetChange: (targetOpt) => {
      ctx.setActiveCanvasTarget(targetOpt);
      syncCanvasPixelDimensions(ctx.canvas, ctx.state.drawingBufferSize());
    },
  });
};

export const createWebGl2RendererService = (
  config: RendererConfig,
): Effect.Effect<GpuRendererService, RendererError, Scope.Scope> =>
  Effect.gen(function* initWebGl2() {
    const canvasOpt = acquireGlCanvas(config);
    if (Option.isNone(canvasOpt)) {
      return yield* createHeadlessRendererService("webgl2", config);
    }
    const { gl, width, height, extensions } = yield* acquireGlContext(canvasOpt.value, config);
    const state = createRendererRuntimeState({
      backend: "webgl2",
      width: config.width,
      height: config.height,
      pixelRatio: config.pixelRatio,
      toneMapping: config.toneMapping,
      toneMappingExposure: config.toneMappingExposure,
      canvas: canvasOpt.value,
    });
    const tracker = createWebGl2Tracker(gl, { extensions, prewarm: state.prewarm });
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        tracker.dispose();
      }),
    );
    let activeCanvasTarget = state.getActiveCanvasTarget();
    const timerQueue: PendingGlTimerQuery[] = [];
    return yield* makeWebGl2Service({
      gl,
      canvas: canvasOpt.value,
      tracker,
      state,
      extensions,
      pushTimer: (item) => {
        timerQueue.push(item);
      },
      drainTimers: () => timerQueue.splice(ZERO),
      fallbackWidth: width,
      fallbackHeight: height,
      getActiveCanvasTarget: () => activeCanvasTarget,
      setActiveCanvasTarget: (next) => {
        activeCanvasTarget = next;
      },
    });
  });
