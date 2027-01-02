import { NOTHING, NO_ITEMS, WHOLE, X_OFFSET } from "@effect-three/numbers";
import { Array as EffArray, Effect, Option, Predicate } from "effect";
import type { Fiber, Scope } from "effect";

import {
  activeSamples,
  createRendererRuntimeState,
  makeTrackedTextureOps,
  packSceneLights,
} from "#/renderer/frame-state/index.ts";
import type { PackedLights, RendererRuntimeState } from "#/renderer/frame-state/index.ts";
import { createHeadlessRendererService } from "#/renderer/headless/index.ts";
import type {
  CanvasSurface,
  GpuRendererService,
  PixelReadRegion,
  RendererConfig,
  RendererError,
  SceneDrawItem,
  SceneRenderInput,
  WebGpuBufferLike,
  WebGpuCanvasContextLike,
  WebGpuDeviceLike,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "#/renderer/scene-input/index.ts";
import { makeBackendService } from "#/renderer/service-shell.ts";

import {
  acquireWebGpu,
  configureGpuContext,
  isGpuCanvasContext,
  listenDeviceLost,
  readGpuBackendInfo,
} from "./webgpu-acquire.ts";
import { executeComputeBatch, executeComputePass, readGpuTexturePixels } from "./webgpu-ops.ts";
import { computeGpuViewProj, packLightUniforms, resolveEnvironment } from "./webgpu-pack.ts";
import {
  beginGpuSceneSession,
  bindMainDrawGroups,
  bindMeshVertexBuffers,
  buildScenePipelineReq,
  collectCustomLightNodes,
  collectSceneDrawItems,
  copyGpuFrameToTexture,
  countDrawItemInstances,
  createWebGpuTracker,
  emitGpuIndexedOrMultiDraw,
  finishGpuTarget,
  invokeDrawHooks,
  runGpuFullscreenQuad,
  runGpuShadowPasses,
  sceneViews,
  writeGpuCubeFace,
} from "./webgpu-pass.ts";
import type {
  CustomLightNodeEntry,
  GpuPassHelperHost,
  GpuScenePassSession,
  SceneDrawEncodeSpec,
  SceneView,
  WebGpuResourceTracker,
} from "./webgpu-pass.ts";

/** @hime5 effect-three.renderer.webgpu.ctx */
interface GpuRenderContext {
  readonly device: WebGpuDeviceLike;
  readonly wrapSwapTexture: (tex: WebGpuTextureLike) => WebGpuTextureLike;
  readonly tracker: WebGpuResourceTracker;
  readonly state: RendererRuntimeState;
  readonly format: WebGpuTextureFormat;
  readonly nativeDevice: Option.Option<GPUDevice>;
  readonly homeGpuCtx: Option.Option<WebGpuCanvasContextLike>;
  readonly canvasCtxCache: WeakMap<object, WebGpuCanvasContextLike>;
  readonly getGpuContext: () => Option.Option<WebGpuCanvasContextLike>;
  readonly setGpuContext: (next: Option.Option<WebGpuCanvasContextLike>) => void;
}

const currentGpuSize = (ctx: GpuRenderContext): Readonly<{ width: number; height: number }> => {
  const activeRt = ctx.state.getActiveRenderTarget();
  if (Option.isSome(activeRt)) {
    return { width: activeRt.value.width, height: activeRt.value.height };
  }
  const activeCanvas = ctx.state.getActiveCanvasTarget();
  if (Option.isSome(activeCanvas)) {
    const { domElement } = activeCanvas.value;
    if (domElement.width > NOTHING && domElement.height > NOTHING) {
      return {
        width: Math.max(WHOLE, Math.trunc(domElement.width)),
        height: Math.max(WHOLE, Math.trunc(domElement.height)),
      };
    }
  }
  return ctx.state.drawingBufferSize();
};

const activeColorTexture = (
  ctx: GpuRenderContext,
  size: Readonly<{ width: number; height: number }>,
): WebGpuTextureLike => {
  const activeRt = ctx.state.getActiveRenderTarget();
  if (Option.isSome(activeRt)) {
    const first = ctx.tracker.ensureRenderTarget(activeRt.value).colorTextures[X_OFFSET];
    if (Predicate.isNotUndefined(first)) {
      return first;
    }
  }
  const gpuCtx = ctx.getGpuContext();
  if (Option.isSome(gpuCtx)) {
    return ctx.wrapSwapTexture(gpuCtx.value.getCurrentTexture());
  }
  return ctx.tracker.ensureTargets(size.width, size.height, ctx.format).colorTexture;
};

const makePassHost = (ctx: GpuRenderContext): GpuPassHelperHost => ({
  device: ctx.device,
  tracker: ctx.tracker,
  state: ctx.state,
  format: ctx.format,
  activeColorTexture: (size) => activeColorTexture(ctx, size),
  currentSize: () => currentGpuSize(ctx),
});

const resolveMainInstBuf = (
  ctx: GpuRenderContext,
  slot: number,
  mats: Float32Array | undefined,
): Option.Option<WebGpuBufferLike> => {
  if (Predicate.isNotUndefined(mats) && mats.byteLength > NO_ITEMS) {
    return Option.some(ctx.tracker.writeInstanceBuffer(`inst:${String(slot)}`, mats));
  }
  return Option.none();
};

const aimGpuViewport = (
  pass: Pick<ReturnType<GpuScenePassSession["getPass"]>, "setViewport">,
  viewport: SceneView["viewport"],
): void => {
  if (Option.isSome(viewport) && Predicate.isNotUndefined(pass.setViewport)) {
    const { x, y, width, height } = viewport.value;
    pass.setViewport(x, y, width, height, NOTHING, WHOLE);
  }
};

const emitCompiledGpuDraw = (
  session: GpuScenePassSession,
  spec: Readonly<{
    pipe: NonNullable<Option.Option.Value<ReturnType<WebGpuResourceTracker["getPipeline"]>>>;
    draw: SceneDrawEncodeSpec;
    geomBufs: ReturnType<WebGpuResourceTracker["getGeometryBuffers"]>;
    instBuf: Option.Option<WebGpuBufferLike>;
    viewport: SceneView["viewport"];
  }>,
): number => {
  session.ensureSnapshotFor(spec.pipe.userTextures);
  invokeDrawHooks(session.host, spec.draw.item.material, {
    onObjectUpdates: spec.pipe.onObjectUpdates,
    sourceObject: spec.draw.item.sourceObject,
  });
  const pass = session.getPass();
  aimGpuViewport(pass, spec.viewport);
  bindMainDrawGroups(session.host, pass, { pipe: spec.pipe, draw: spec.draw });
  bindMeshVertexBuffers(pass, spec.geomBufs, spec.instBuf);
  const tris = emitGpuIndexedOrMultiDraw(pass, spec.draw.item, spec.geomBufs.getIndexCount());
  session.markDrawn(spec.draw.item.material.depthWrite);
  return tris;
};

const encodeGpuDraw = (
  ctx: GpuRenderContext,
  session: GpuScenePassSession,
  spec: Readonly<{
    draw: SceneDrawEncodeSpec;
    viewport: SceneView["viewport"];
    customLightNodes: readonly CustomLightNodeEntry[];
    shadowNodes: readonly CustomLightNodeEntry[];
  }>,
): number => {
  const geomBufs = ctx.tracker.getGeometryBuffers(
    spec.draw.item.geometry,
    spec.draw.item.geometryKey,
  );
  const instBuf = resolveMainInstBuf(ctx, spec.draw.slot, spec.draw.item.instanceMatrices);
  const pipeOpt = ctx.tracker.getPipeline(
    buildScenePipelineReq(session.host, {
      item: spec.draw.item,
      input: spec.draw.input,
      layout: geomBufs.schema,
      hasInstanceMatrix: Option.isSome(instBuf),
      shadowNodes: spec.shadowNodes,
      customLightNodes: spec.customLightNodes,
    }),
  );
  if (Option.isNone(pipeOpt)) {
    return NOTHING;
  }
  return emitCompiledGpuDraw(session, {
    pipe: pipeOpt.value,
    draw: spec.draw,
    geomBufs,
    instBuf,
    viewport: spec.viewport,
  });
};

const encodeItemViews = (
  ctx: GpuRenderContext,
  session: GpuScenePassSession,
  spec: Readonly<{
    firstSlot: number;
    views: readonly Readonly<{ view: SceneView; viewProj: SceneDrawEncodeSpec["viewProj"] }>[];
    draw: Omit<SceneDrawEncodeSpec, "camera" | "slot" | "viewProj">;
    customLightNodes: readonly CustomLightNodeEntry[];
    shadowNodes: readonly CustomLightNodeEntry[];
  }>,
): number => {
  const { firstSlot, views, draw, ...nodes } = spec;
  let triangles = 0;
  for (const [index, { view, viewProj }] of views.entries()) {
    if (view.shows(draw.item)) {
      const { camera, viewport } = view;
      const slot = firstSlot + index;
      const placed = { ...draw, camera, viewProj, slot };
      triangles += encodeGpuDraw(ctx, session, { ...nodes, viewport, draw: placed });
    }
  }
  return triangles;
};

const encodeAllGpuDraws = (
  ctx: GpuRenderContext,
  session: GpuScenePassSession,
  spec: Readonly<{
    draws: readonly SceneDrawItem[];
    input: SceneRenderInput;
    lights: PackedLights;
    shadowNodes: readonly CustomLightNodeEntry[];
  }>,
): number => {
  const { input, lights, shadowNodes } = spec;
  const views = EffArray.map((view: SceneView) => ({
    view,
    viewProj: computeGpuViewProj(view.camera),
  }))(sceneViews(ctx.state, input.camera));
  const size = currentGpuSize(ctx);
  const lightBuf = ctx.tracker.writeUniform("light", packLightUniforms(lights));
  const customLightNodes = collectCustomLightNodes(input.lights, ctx.state.liveSpots);
  let triangles = 0;
  for (const [index, item] of spec.draws.entries()) {
    const environment = resolveEnvironment(item.material, {
      input,
      store: ctx.state.environments,
    });
    triangles += encodeItemViews(ctx, session, {
      firstSlot: index * views.length,
      views,
      draw: { item, input, lights, lightBuf, size, environment },
      customLightNodes,
      shadowNodes,
    });
  }
  return triangles;
};

const resolveSwapColorOpt = (
  ctx: GpuRenderContext,
  activeTarget: ReturnType<RendererRuntimeState["getActiveRenderTarget"]>,
): Option.Option<WebGpuTextureLike> => {
  if (Option.isSome(activeTarget)) {
    return Option.none();
  }
  return Option.some(activeColorTexture(ctx, currentGpuSize(ctx)));
};

const encodeAndSubmitScene = (
  ctx: GpuRenderContext,
  spec: Readonly<{
    draws: readonly SceneDrawItem[];
    input: SceneRenderInput;
    lights: PackedLights;
  }>,
): number => {
  const encoder = ctx.device.createCommandEncoder();
  const host = makePassHost(ctx);
  const shadowNodes = runGpuShadowPasses(host, spec.input);
  const activeTarget = ctx.state.getActiveRenderTarget();
  const session = beginGpuSceneSession(encoder, host, {
    target: activeTarget,
    opening: ctx.state.clearing.open(activeTarget, spec.input),
    swapColorTex: resolveSwapColorOpt(ctx, activeTarget),
  });
  const triangles = encodeAllGpuDraws(ctx, session, { ...spec, shadowNodes });
  session.finish();
  ctx.device.queue.submit([encoder.finish()]);
  finishGpuTarget(host, activeTarget);
  return triangles;
};

const executeGpuFrame = (
  ctx: GpuRenderContext,
  input: SceneRenderInput,
): Readonly<{ drawCalls: number; triangles: number; instances: number }> => {
  const target = ctx.state.getActiveRenderTarget();
  const draws = collectSceneDrawItems(input, {
    linearOutput: Option.isSome(target),
    samples: activeSamples(ctx.state),
    cutsInHardware: Option.exists(ctx.nativeDevice, ({ features }) =>
      features.has("clip-distances"),
    ),
    order: ctx.state.ordering.current(),
    recordings: ctx.state.recordings.of(target, input.camera),
  });
  const lights = packSceneLights(input.lights);
  const triangles = encodeAndSubmitScene(ctx, { draws, input, lights });
  return { drawCalls: draws.length, triangles, instances: countDrawItemInstances(draws) };
};

const readGpuScreenPixels = (
  ctx: GpuRenderContext,
  region?: PixelReadRegion,
): Effect.Effect<Uint8Array> => {
  const size = currentGpuSize(ctx);
  return readGpuTexturePixels(
    { device: ctx.device, texture: activeColorTexture(ctx, size), ...size },
    region,
  );
};

const readGpuRtPixels = (
  ctx: GpuRenderContext,
  target: Parameters<WebGpuResourceTracker["ensureRenderTarget"]>[0],
  region?: PixelReadRegion,
): Effect.Effect<Uint8Array> => {
  const rtGpu = ctx.tracker.ensureRenderTarget(target);
  const tex = rtGpu.colorTextures[X_OFFSET] ?? ctx.tracker.getWhiteTexture();
  const firstAtt = target.attachments[X_OFFSET];
  let fmt = target.format;
  if (Predicate.isNotUndefined(firstAtt)) {
    fmt = firstAtt.format;
  }
  const { width, height, place } = rtGpu;
  return readGpuTexturePixels(
    { device: ctx.device, texture: tex, width, height, format: fmt, place },
    region,
  );
};

const resolveOrConfigureCanvasCtx = (
  ctx: GpuRenderContext,
  domElement: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
): Option.Option<WebGpuCanvasContextLike> => {
  const cached = ctx.canvasCtxCache.get(domElement);
  if (Predicate.isNotUndefined(cached)) {
    return Option.some(cached);
  }
  if (Option.isSome(ctx.nativeDevice)) {
    const raw: unknown = domElement.getContext("webgpu");
    if (isGpuCanvasContext(raw)) {
      configureGpuContext(raw, ctx.nativeDevice.value, {
        format: ctx.format,
        alpha: ctx.state.clearing.isTransparent,
      });
      ctx.canvasCtxCache.set(domElement, raw);
      return Option.some(raw);
    }
  }
  return Option.none();
};

const handleGpuCanvasSwitch = (
  ctx: GpuRenderContext,
  targetOpt: Parameters<
    NonNullable<Parameters<typeof makeBackendService>[0]["onCanvasTargetChange"]>
  >[0],
): void => {
  if (Option.isNone(targetOpt)) {
    ctx.setGpuContext(ctx.homeGpuCtx);
    return;
  }
  ctx.setGpuContext(resolveOrConfigureCanvasCtx(ctx, targetOpt.value.domElement));
};

const buildGpuOpsCore = (
  ctx: GpuRenderContext,
): Omit<
  Parameters<typeof makeBackendService>[0],
  "backend" | "state" | "dispatchCompute" | "dispatchComputeBatch"
> => ({
  renderScene: (input) => Effect.sync(() => executeGpuFrame(ctx, input)),
  screenSize: () => currentGpuSize(ctx),
  readPixels: (region) => readGpuScreenPixels(ctx, region),
  readRenderTargetPixels: (target, region) => readGpuRtPixels(ctx, target, region),
  compileAsync: (shaderSource): Effect.Effect<Fiber.Fiber<number>> =>
    Effect.forkChild(
      Effect.sync(() => {
        ctx.device.createShaderModule({ code: shaderSource });
        return shaderSource.length;
      }),
    ),
  ...makeTrackedTextureOps(ctx.tracker, ctx.state),
  renderFullscreenQuad: (target, material) =>
    Effect.sync(() => {
      runGpuFullscreenQuad(makePassHost(ctx), target, material);
    }),
  copyFramebufferToTexture: (texture, region) =>
    Effect.sync(() => {
      copyGpuFrameToTexture(makePassHost(ctx), texture, region);
    }),
  nativeDevice: ctx.nativeDevice,
  writeCubeFace: (target, face) =>
    Effect.sync(() => {
      writeGpuCubeFace(ctx, target, face);
    }),
  getBackendInfo: () => readGpuBackendInfo(ctx.device),
  waitForGpuIdle: Effect.suspend(() => {
    const onDone = ctx.device.queue.onSubmittedWorkDone;
    if (Predicate.isNotUndefined(onDone)) {
      return Effect.promise(() => onDone());
    }
    return Effect.void;
  }),
  onDeviceLost: (handler) => listenDeviceLost(ctx.device.lost, handler),
  onCanvasTargetChange: (targetOpt): void => {
    handleGpuCanvasSwitch(ctx, targetOpt);
  },
});

const makeWebGpuService = (ctx: GpuRenderContext): Effect.Effect<GpuRendererService> => {
  const computeCtx = {
    device: ctx.device,
    pipelineCache: ctx.tracker.computePipelines,
    resolveTexture: (
      input: Parameters<WebGpuResourceTracker["getTexture"]>[0],
    ): WebGpuTextureLike => ctx.tracker.getTexture(input),
    prewarm: ctx.state.prewarm,
  };
  return makeBackendService({
    backend: "webgpu",
    state: ctx.state,
    ...buildGpuOpsCore(ctx),
    gpuClock: ctx.device.clock ?? Option.none(),
    dispatchCompute: (input) =>
      Effect.sync(() => {
        executeComputePass(computeCtx, input);
      }),
    dispatchComputeBatch: (passes) =>
      Effect.sync(() => {
        executeComputeBatch(computeCtx, passes);
      }),
  });
};

const makeRuntimeStateForGpu = (config: RendererConfig): RendererRuntimeState => {
  const base = {
    backend: "webgpu" as const,
    width: config.width,
    height: config.height,
    pixelRatio: config.pixelRatio,
    toneMapping: config.toneMapping,
    toneMappingExposure: config.toneMappingExposure,
    stencil: config.stencil,
    sampling: config,
    alpha: config.alpha,
  };
  if (Predicate.isNotUndefined(config.canvas)) {
    return createRendererRuntimeState({ ...base, canvas: config.canvas });
  }
  return createRendererRuntimeState(base);
};

const initCanvasCtxCache = (
  canvas: RendererConfig["canvas"],
  gpuContext: Option.Option<WebGpuCanvasContextLike>,
): WeakMap<object, WebGpuCanvasContextLike> => {
  const cache = new WeakMap<object, WebGpuCanvasContextLike>();
  if (Predicate.isNotUndefined(canvas) && Option.isSome(gpuContext)) {
    cache.set(canvas, gpuContext.value);
  }
  return cache;
};

export const createWebGpuRendererService = Effect.fn(function* createWebGpuRendererService(
  config: RendererConfig,
): Effect.fn.Return<GpuRendererService, RendererError, Scope.Scope> {
  const acquiredOpt = yield* acquireWebGpu(config);
  if (Option.isNone(acquiredOpt)) {
    return yield* createHeadlessRendererService("webgpu", config);
  }
  const { device, wrapSwapTexture, format, nativeDevice, gpuContext } = acquiredOpt.value;
  let currentGpuCtx = gpuContext;
  const state = makeRuntimeStateForGpu(config);
  const tracker = createWebGpuTracker(device, state.depthFormat);
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      tracker.dispose();
    }),
  );
  return yield* makeWebGpuService({
    device,
    wrapSwapTexture,
    tracker,
    state,
    format,
    nativeDevice,
    homeGpuCtx: gpuContext,
    canvasCtxCache: initCanvasCtxCache(config.canvas, gpuContext),
    getGpuContext: () => currentGpuCtx,
    setGpuContext: (next) => {
      currentGpuCtx = next;
    },
  });
});
