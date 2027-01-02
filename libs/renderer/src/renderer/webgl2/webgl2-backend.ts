import { NOTHING, NO_ITEMS, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Effect, Option } from "effect";
import type { Fiber, Scope } from "effect";

import { createHeadlessRendererService } from "#/renderer/headless/index.ts";
import { normalizeCameraInput } from "#/renderer/scene-input/index.ts";
import type {
  CanvasSurface,
  CanvasTargetHandle,
  GpuRendererService,
  RendererConfig,
  RendererError,
  SceneDrawItem,
  SceneRenderInput,
} from "#/renderer/scene-input/index.ts";
import { makeBackendService, noopDispatchCompute } from "#/renderer/service-shell.ts";

import {
  acquireGlCanvas,
  acquireGlContext,
  blitCanvasToTarget,
  compileGlShaderSource,
  readGlBackendInfo,
  subscribeGlDeviceLost,
  syncCanvasPixelDimensions,
} from "./webgl2-acquire.ts";
import type { GlExtensions, MrtAttachmentSpec } from "./webgl2-acquire.ts";
import {
  bindFrameSceneTarget,
  bindGlProgramUserResources,
  collectCustomLightNodes,
  collectEnabledPasses,
  collectSceneDrawItems,
  copyGlFrameToTexture,
  countDrawItemInstances,
  createGlViewportSnapSession,
  activeSamples,
  createRendererRuntimeState,
  finishGlPostAndPresent,
  invokeGlMaterialHooks,
  issueGlDraw,
  makeTrackedTextureOps,
  packSceneLights,
  readGlPixelsOptionalRegion,
  readGlRtPixels,
  resolveAlbedoTexture,
  resolveGlMatProgram,
  resolvePendingGlTimers,
  runGlFullscreenQuad,
  runGlShadowPasses,
  runTimedGlPass,
  sceneViews,
  writeGlCubeFace,
} from "./webgl2-post.ts";
import type {
  CustomLightNodeEntry,
  GlBoundSceneTarget,
  GlPassHelperContext,
  GlViewportSnapSession,
  PackedLights,
  PendingGlTimerQuery,
  RendererRuntimeState,
  SceneView,
} from "./webgl2-post.ts";
import { createWebGl2Tracker } from "./webgl2-resources.ts";
import type { GlMaterialProgramEntry, WebGl2ResourceTracker } from "./webgl2-resources.ts";
import {
  GL_NULL,
  applyDrawGlState,
  applyGlViewportRect,
  applyMrtAttachmentBlendModes,
  bindGlLightUniforms,
  bindGlMaterialUniforms,
  computeGlViewProj,
  measureScreen,
  openGlSurface,
  resolveEnvironment,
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
  readonly shadowNodes: readonly CustomLightNodeEntry[];
  readonly snapSession: GlViewportSnapSession;
  readonly outputs: GlBoundSceneTarget["outputs"];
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
      WHOLE,
      Math.trunc(ctx.canvas.width || ctx.gl.drawingBufferWidth || ctx.fallbackWidth),
    ),
    height: Math.max(
      WHOLE,
      Math.trunc(ctx.canvas.height || ctx.gl.drawingBufferHeight || ctx.fallbackHeight),
    ),
  };
};

const setAlbedoTopDown = (
  ctx: GlRenderContext,
  program: WebGLProgram,
  glTex: Option.Option<WebGLTexture>,
): void => {
  ctx.gl.uniform1f(
    ctx.gl.getUniformLocation(program, "uTopDown_uAlbedoMap"),
    Number(Option.exists(glTex, ctx.tracker.isTargetTexture)),
  );
};

const bindWhiteTexture = (ctx: GlRenderContext): void => {
  const fallback = ctx.tracker.getWhiteTexture();
  if (Option.isSome(fallback)) {
    ctx.gl.bindTexture(ctx.gl.TEXTURE_2D, fallback.value);
  }
};

const bindAlbedoTexture = (
  ctx: GlRenderContext,
  program: WebGLProgram,
  spec: Readonly<{ input: SceneRenderInput; materialId: string }>,
): number => {
  const texDesc = resolveAlbedoTexture(spec.input.textures, spec.materialId);
  ctx.gl.activeTexture(ctx.gl.TEXTURE0);
  const glTex = texDesc.pipe(Option.flatMap((desc) => ctx.tracker.getTexture(desc)));
  setAlbedoTopDown(ctx, program, glTex);
  if (Option.isSome(glTex)) {
    ctx.gl.bindTexture(ctx.gl.TEXTURE_2D, glTex.value);
    return WHOLE;
  }
  bindWhiteTexture(ctx);
  return NOTHING;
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
  applyDrawGlState(ctx.gl, item);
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
    hasAlbedoMap: bindAlbedoTexture(ctx, spec.progEntry.program, {
      input: spec.frame.input,
      materialId: item.material.id,
    }),
    screen: measureScreen(ctx.state, spec.frame.size),
    center: item.center,
  });
  bindGlLightUniforms(ctx.gl, spec.progEntry.program, spec.frame.lights);
  const environment = resolveEnvironment(item.material, {
    input: spec.frame.input,
    store: ctx.state.environments,
  });
  bindGlProgramUserResources(spec.frame.helperCtx, spec.progEntry, {
    environment,
    areaTable: spec.frame.lights.areaTable,
  });
  return issueGlDraw(ctx.gl, spec.vao, {
    item,
    totalIndices: spec.indexCount,
    instBuffer: ctx.tracker.getInstanceMatrixBuffer(),
  });
};

const runResolvedGlDraw = (
  ctx: GlRenderContext,
  item: SceneDrawItem,
  spec: Readonly<{
    progEntry: GlMaterialProgramEntry;
    vao: WebGLVertexArrayObject;
    indexCount: number;
    frame: GlSceneFrame;
  }>,
): number => {
  spec.frame.snapSession.ensureSnapshotFor(spec.progEntry.userTextures);
  invokeGlMaterialHooks(spec.progEntry, item.material, {
    object: item.sourceObject,
    frameId: ctx.state.getFrameId(),
  });
  const tris = bindAndIssueGlItem(ctx, item, spec);
  spec.frame.snapSession.markDrawn(item.material.depthWrite);
  return tris;
};

const drawSingleGlItem = (
  ctx: GlRenderContext,
  item: SceneDrawItem,
  frame: GlSceneFrame,
): number => {
  const vaoEntry = ctx.tracker.getGeometryVao(item.geometry, item.geometryKey);
  if (Option.isNone(vaoEntry)) {
    return NOTHING;
  }
  const progEntry = resolveGlMatProgram(frame.helperCtx, {
    item,
    input: frame.input,
    shadowNodes: frame.shadowNodes,
    customLightNodes: frame.customLightNodes,
    outputs: frame.outputs,
    layout: vaoEntry.value.schema,
  });
  if (Option.isNone(progEntry)) {
    return NOTHING;
  }
  return runResolvedGlDraw(ctx, item, {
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

const aimGlViewport = (
  gl: Pick<WebGL2RenderingContext, "viewport">,
  viewport: SceneView["viewport"],
  surface: Readonly<{ height: number }>,
): void => {
  if (Option.isSome(viewport)) {
    const { x, y, width, height } = viewport.value;
    gl.viewport(x, surface.height - height - y, width, height);
  }
};

const drawGlViews = (
  ctx: GlRenderContext,
  draws: readonly SceneDrawItem[],
  frame: GlSceneFrame,
): number => {
  const views = EffArray.map((view: SceneView) => ({
    view,
    own: { ...frame, camera: view.camera, viewProj: computeGlViewProj(view.camera) },
  }))(sceneViews(ctx.state, frame.input.camera));
  let total = 0;
  for (const item of draws) {
    for (const { view, own } of views) {
      if (view.shows(item)) {
        aimGlViewport(ctx.gl, view.viewport, frame.size);
        total += drawSingleGlItem(ctx, item, own);
      }
    }
  }
  return total;
};

const drawGlScenePass = (
  ctx: GlRenderContext,
  draws: readonly SceneDrawItem[],
  frame: GlSceneFrame,
): number => {
  const target = ctx.state.getActiveRenderTarget();
  applyGlViewportRect(ctx.gl, ctx.state.getActiveViewport(), frame.size);
  openGlSurface(ctx.gl, ctx.state.clearing.open(target, frame.input));
  const total = drawGlViews(ctx, draws, frame);
  ctx.gl.bindVertexArray(GL_NULL);
  return total;
};

const buildGlSceneFrame = (
  helperCtx: GlPassHelperContext,
  spec: Readonly<{
    input: SceneRenderInput;
    shadowNodes: readonly CustomLightNodeEntry[];
    customLightNodes: readonly CustomLightNodeEntry[];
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
    customLightNodes: spec.customLightNodes,
    shadowNodes: spec.shadowNodes,
    snapSession: createGlViewportSnapSession(helperCtx.gl, helperCtx.tracker, spec.bound),
    outputs: spec.bound.outputs,
    attachments: spec.bound.attachments,
    size: spec.size,
  };
};

const prepareGlFrameSetup = (
  ctx: GlRenderContext,
  helperCtx: GlPassHelperContext,
  input: SceneRenderInput,
): Readonly<{
  draws: readonly SceneDrawItem[];
  enabledPasses: ReturnType<typeof collectEnabledPasses>;
  size: Readonly<{ width: number; height: number }>;
  bound: GlBoundSceneTarget;
  frame: GlSceneFrame;
}> => {
  const shadowNodes = runGlShadowPasses(helperCtx, input);
  const enabledPasses = collectEnabledPasses(input);
  const size = currentGlSize(ctx);
  const draws = collectSceneDrawItems(input, {
    linearOutput: Option.isSome(ctx.state.getActiveRenderTarget()),
    samples: activeSamples(ctx.state),
    cutsInHardware: ctx.extensions.clipDistance,
    order: ctx.state.ordering.current(),
  });
  const customLightNodes = collectCustomLightNodes(input.lights, ctx.state.liveSpots);
  const bound = bindFrameSceneTarget(helperCtx, {
    size,
    draws,
    input,
    shadowNodes,
    customLightNodes,
    hasPost: enabledPasses.length > NO_ITEMS,
  });
  const frame = buildGlSceneFrame(helperCtx, { input, shadowNodes, customLightNodes, bound, size });
  return { draws, enabledPasses, size, bound, frame };
};

const executeGlFrame = (
  ctx: GlRenderContext,
  input: SceneRenderInput,
): Readonly<{ drawCalls: number; triangles: number; instances: number }> => {
  ctx.tracker.sweepDisposed();
  const helperCtx = makePassHelperCtx(ctx);
  const setup = prepareGlFrameSetup(ctx, helperCtx, input);
  const triangles = runTimedGlPass(
    helperCtx,
    { name: "scene", width: setup.size.width, height: setup.size.height },
    () => drawGlScenePass(ctx, setup.draws, setup.frame),
  );
  finishGlPostAndPresent(helperCtx, {
    bound: setup.bound,
    enabledPasses: setup.enabledPasses,
    size: setup.size,
    snapSession: setup.frame.snapSession,
  });
  return {
    drawCalls: setup.draws.length,
    triangles,
    instances: countDrawItemInstances(setup.draws),
  };
};

const makeGlTargetWriters = (
  ctx: GlRenderContext,
  helperCtx: GlPassHelperContext,
): Pick<
  Parameters<typeof makeBackendService>[0],
  "copyFramebufferToTexture" | "renderFullscreenQuad" | "writeCubeFace"
> => ({
  copyFramebufferToTexture: copyGlFrameToTexture(helperCtx),
  renderFullscreenQuad: (target, material) =>
    Effect.sync(() => {
      runGlFullscreenQuad(helperCtx, target, material);
    }),
  writeCubeFace: (target, face) =>
    Effect.sync(() => {
      writeGlCubeFace(ctx, target, face);
    }),
});

const makeWebGl2Service = (ctx: GlRenderContext): Effect.Effect<GpuRendererService> => {
  const helperCtx = makePassHelperCtx(ctx);
  return makeBackendService({
    backend: "webgl2",
    state: ctx.state,
    renderScene: (input) => Effect.sync(() => executeGlFrame(ctx, input)),
    screenSize: () => currentGlSize(ctx),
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
    ...makeGlTargetWriters(ctx, helperCtx),
    nativeDevice: Option.some(ctx.gl),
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

export const createWebGl2RendererService = Effect.fn(function* createWebGl2RendererService(
  config: RendererConfig,
): Effect.fn.Return<GpuRendererService, RendererError, Scope.Scope> {
  const canvasOpt = yield* acquireGlCanvas(config);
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
    stencil: config.stencil,
    sampling: config,
    alpha: config.alpha,
    canvas: canvasOpt.value,
  });
  const tracker = createWebGl2Tracker(gl, {
    extensions,
    prewarm: state.prewarm,
    depthFormat: state.depthFormat,
  });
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
    drainTimers: () => timerQueue.splice(NOTHING),
    fallbackWidth: width,
    fallbackHeight: height,
    getActiveCanvasTarget: () => activeCanvasTarget,
    setActiveCanvasTarget: (next) => {
      activeCanvasTarget = next;
    },
  });
});
