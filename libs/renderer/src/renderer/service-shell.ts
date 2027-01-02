import { NOTHING, STEP, WHOLE, X_OFFSET, Y_OFFSET } from "@effect-three/numbers";
import { Effect, Option, Predicate, Ref } from "effect";
import type { Fiber } from "effect";

import { applyToneMapping } from "#/output-color/index.ts";
import type {
  BackendInfo,
  BackendKind,
  MaterialInput,
  RenderBundleDescriptor,
  RenderStats,
  RenderTargetHandle,
  TextureInput,
  TextureRegionUpload,
} from "#/types.ts";

import {
  countBundleInstances,
  countBundleTriangles,
  makeClearControls,
  makeScreenRenderer,
  withClearing,
} from "./clear-controls.ts";
import type {
  CubeRenderTargetHandle,
  DeviceLostInfo,
  FrameInfo,
  PassTimingEntry,
  ProfileResult,
  RenderInspector,
} from "./contract.ts";
import {
  executeCubeCamera,
  executeEquirectToCube,
  executePmremFromMap,
  executePmremFromScene,
  makeScenePreparer,
  storeCubeFace,
} from "./environment/index.ts";
import type { PmremRenderHost } from "./environment/index.ts";
import {
  EVERY_PART,
  defaultBackendInfoForKind,
  runPassWithInspector,
} from "./frame-state/index.ts";
import type { RendererRuntimeState } from "./frame-state/index.ts";
import type {
  CanvasSurface,
  CanvasTargetHandle,
  ComputeDispatchInput,
  ComputePassHandle,
  CubeFaceWrite,
  FrameCopyTexture,
  GpuRendererService,
  PixelReadRegion,
  PmremOptions,
  SceneRenderInput,
} from "./scene-input/index.ts";
import { computeBatchDims, createCanvasTargetHandle } from "./targets/index.ts";

/** @hime5 effect-three.renderer.service-shell.frame-counts */
export interface FrameDrawCounts {
  readonly drawCalls: number;
  readonly triangles: number;
  readonly instances?: number;
}

/** @hime5 effect-three.renderer.service-shell.ops */
export interface BackendOps {
  readonly backend: BackendKind;
  readonly state: RendererRuntimeState;
  readonly renderScene: (input: SceneRenderInput) => Effect.Effect<FrameDrawCounts>;
  readonly screenSize?: () => ReturnType<RendererRuntimeState["drawingBufferSize"]>;
  readonly readPixels: (region?: PixelReadRegion) => Effect.Effect<Uint8Array>;
  readonly dispatchCompute: (input: ComputeDispatchInput) => Effect.Effect<void>;
  readonly dispatchComputeBatch?: (
    passes: readonly (ComputeDispatchInput | ComputePassHandle)[],
  ) => Effect.Effect<void>;
  readonly compileAsync: (shaderSource: string) => Effect.Effect<Fiber.Fiber<number>>;
  readonly initTexture?: (texture: TextureInput) => Effect.Effect<void>;
  readonly uploadTextureRegion?: (
    texture: TextureInput,
    region: TextureRegionUpload,
  ) => Effect.Effect<void>;
  readonly writeCubeFace?: (
    target: CubeRenderTargetHandle,
    face: CubeFaceWrite,
  ) => Effect.Effect<void>;
  readonly copyFramebufferToTexture?: (
    texture: FrameCopyTexture,
    region: PixelReadRegion,
  ) => Effect.Effect<void>;
  readonly nativeDevice?: Option.Option<GPUDevice | WebGL2RenderingContext>;
  readonly readRenderTargetPixels?: (
    target: RenderTargetHandle,
    region?: PixelReadRegion,
  ) => Effect.Effect<Uint8Array>;
  readonly renderFullscreenQuad?: (
    target: RenderTargetHandle | null,
    material: MaterialInput,
  ) => Effect.Effect<void>;
  readonly resolvePassTimings?: Effect.Effect<void>;
  readonly gpuClock?: GpuRendererService["gpuClock"];
  readonly getBackendInfo?: () => BackendInfo;
  readonly waitForGpuIdle?: Effect.Effect<void>;
  readonly onDeviceLost?: (handler: (info: DeviceLostInfo) => void) => () => void;
  readonly onResize?: (width: number, height: number, pixelRatio: number) => void;
  readonly onCanvasTargetChange?: (target: Option.Option<CanvasTargetHandle>) => void;
}

export const noopDispatchCompute = (_input: ComputeDispatchInput): Effect.Effect<void> =>
  Effect.void;

const notifyBackendResize = (ops: BackendOps): void => {
  if (Predicate.isNotUndefined(ops.onResize)) {
    ops.onResize(ops.state.getWidth(), ops.state.getHeight(), ops.state.getPixelRatio());
  }
};

type CanvasSizingSlice = Pick<
  GpuRendererService,
  "setSize" | "setPixelRatio" | "getDrawingBufferSize" | "getSamples"
>;

/** @hime5 effect-three.renderer.service-shell.canvas-control-slice */
type CanvasControlSlice = Pick<
  GpuRendererService,
  "domElement" | "createCanvasTarget" | "getCanvasTarget" | "setCanvasTarget"
> &
  CanvasSizingSlice;

const makeCanvasSizing = (ops: BackendOps): CanvasSizingSlice => ({
  setSize: (width, height, updateStyle = true): Effect.Effect<void> =>
    Effect.sync(() => {
      ops.state.setSize(width, height);
      const active = ops.state.getActiveCanvasTarget();
      if (Option.isSome(active)) {
        active.value.setSize(ops.state.getWidth(), ops.state.getHeight(), updateStyle);
      }
      notifyBackendResize(ops);
    }),
  setPixelRatio: (ratio): Effect.Effect<void> =>
    Effect.sync(() => {
      ops.state.setPixelRatio(ratio);
      const active = ops.state.getActiveCanvasTarget();
      if (Option.isSome(active)) {
        active.value.setPixelRatio(ops.state.getPixelRatio());
      }
      notifyBackendResize(ops);
    }),
  getSamples: Effect.sync(() => ops.state.samples),
  getDrawingBufferSize: Effect.sync(() => ops.state.drawingBufferSize()),
});

const buildCanvasControls = (ops: BackendOps): CanvasControlSlice => ({
  get domElement(): Option.Option<HTMLCanvasElement | OffscreenCanvas | CanvasSurface> {
    return ops.state.getActiveCanvasTarget().pipe(Option.map((target) => target.domElement));
  },
  createCanvasTarget: (canvas): Effect.Effect<CanvasTargetHandle> =>
    Effect.sync(() => {
      const target = createCanvasTargetHandle(canvas, {
        width: Math.max(WHOLE, canvas.width || ops.state.getWidth()),
        height: Math.max(WHOLE, canvas.height || ops.state.getHeight()),
        pixelRatio: ops.state.getPixelRatio(),
      });
      ops.state.recordResource("canvas-target", target.id);
      return target;
    }),
  getCanvasTarget: Effect.sync(() => ops.state.getActiveCanvasTarget()),
  setCanvasTarget: (target): Effect.Effect<void> =>
    Effect.sync(() => {
      ops.state.setActiveCanvasTarget(Option.fromNullishOr(target));
      if (Predicate.isNotUndefined(ops.onCanvasTargetChange)) {
        ops.onCanvasTargetChange(ops.state.getActiveCanvasTarget());
      }
    }),
  ...makeCanvasSizing(ops),
});

const buildProfiler = (
  ops: BackendOps,
): Pick<GpuRendererService, "setInspector" | "profileFrame" | "profilePasses"> => {
  const { state } = ops;
  const profileFrame = Effect.fn(function* profileFrame<TVal>(
    run: Effect.Effect<TVal>,
  ): Effect.fn.Return<Readonly<{ value: TVal; profile: ProfileResult }>> {
    const startIdx = state.getPassTimingsCount();
    const wasProfiling = state.isProfiling();
    state.setProfiling(true);
    const startMs = state.timestampMs();
    const value = yield* run.pipe(
      Effect.ensuring(
        Effect.sync(() => {
          state.setProfiling(wasProfiling);
        }),
      ),
    );
    if (Predicate.isNotUndefined(ops.resolvePassTimings)) {
      yield* ops.resolvePassTimings;
    }
    const totalMs = Math.max(NOTHING, state.timestampMs() - startMs);
    return { value, profile: { totalMs, passes: state.getPassTimingsSince(startIdx) } };
  });
  return {
    setInspector: (inspector: RenderInspector | null): Effect.Effect<void> =>
      Effect.sync(() => {
        state.setInspector(Option.fromNullishOr(inspector));
      }),
    profileFrame,
    profilePasses: <TVal>(
      run: Effect.Effect<TVal>,
    ): Effect.Effect<Readonly<{ value: TVal; passes: readonly PassTimingEntry[] }>> =>
      profileFrame(run).pipe(
        Effect.map(({ value, profile }) => ({ value, passes: profile.passes })),
      ),
  };
};

const buildBackendQueries = (
  ops: BackendOps,
): Pick<GpuRendererService, "getBackendInfo" | "waitForGpuIdle" | "onDeviceLost"> => ({
  getBackendInfo: Effect.sync(() => {
    if (Predicate.isNotUndefined(ops.getBackendInfo)) {
      return ops.getBackendInfo();
    }
    return defaultBackendInfoForKind(ops.backend);
  }),
  waitForGpuIdle: ops.waitForGpuIdle ?? Effect.void,
  onDeviceLost: (handler): Effect.Effect<() => void> =>
    Effect.sync(() => {
      if (Predicate.isNotUndefined(ops.onDeviceLost)) {
        return ops.onDeviceLost(handler);
      }
      return (): void => {
        ops.state.setProfiling(ops.state.isProfiling());
      };
    }),
});

const buildTelemetryControls = (
  ops: BackendOps,
  statsRef: Ref.Ref<RenderStats>,
): Pick<
  GpuRendererService,
  | "setFrameAutoUpdate"
  | "updateFrame"
  | "getFrameInfo"
  | "setToneMapping"
  | "getToneMapping"
  | "getToneMappingExposure"
  | "setShadowMapEnabled"
  | "getBackendInfo"
  | "waitForGpuIdle"
  | "onDeviceLost"
  | "setInspector"
  | "profileFrame"
  | "profilePasses"
> => ({
  setFrameAutoUpdate: (enabled) =>
    Effect.sync(() => {
      ops.state.setFrameAutoUpdate(enabled);
    }),
  updateFrame: (delta = NOTHING) => Effect.sync(() => ops.state.advanceFrame(delta)),
  getFrameInfo: Ref.get(statsRef).pipe(
    Effect.map((stats): FrameInfo => ({
      frame: Math.max(stats.frame, ops.state.getFrameId()),
      drawCalls: stats.drawCalls,
      triangles: stats.triangles,
      instances: stats.instances,
      resourceLog: ops.state.getResourceLog(),
    })),
  ),
  setToneMapping: (kind, exposure) =>
    Effect.sync(() => {
      ops.state.setToneMapping(kind, exposure);
    }),
  getToneMapping: Effect.sync(() => ops.state.getToneMapping()),
  getToneMappingExposure: Effect.sync(() => ops.state.getToneMappingExposure()),
  setShadowMapEnabled: (enabled) =>
    Effect.sync(() => {
      ops.state.setShadowMapEnabled(enabled);
    }),
  ...buildBackendQueries(ops),
  ...buildProfiler(ops),
});

const makeReadTargetPixels =
  (ops: BackendOps): GpuRendererService["readRenderTargetPixels"] =>
  (target, region) => {
    if (Predicate.isNotUndefined(ops.readRenderTargetPixels)) {
      return ops.readRenderTargetPixels(target, region);
    }
    return ops.readPixels(region);
  };

const makeFullscreenQuadRunner =
  (ops: BackendOps): GpuRendererService["renderFullscreenQuad"] =>
  (target, material) => {
    if (Predicate.isUndefined(ops.renderFullscreenQuad)) {
      return Effect.void;
    }
    let spec: Readonly<{ name: string; dims?: Readonly<{ width: number; height: number }> }> = {
      name: "fullscreen-quad",
    };
    if (Predicate.isNotNull(target)) {
      spec = { name: "fullscreen-quad", dims: { width: target.width, height: target.height } };
    }
    const stored = storeCubeFace(ops, Option.fromNullOr(target));
    return runPassWithInspector(ops.state, spec, ops.renderFullscreenQuad(target, material)).pipe(
      Effect.andThen(stored),
    );
  };

type BaseTargetSlice = Pick<
  GpuRendererService,
  | "setRenderTarget"
  | "copyFramebufferToTexture"
  | "getNativeDevice"
  | "getRenderTarget"
  | "setViewport"
  | "readRenderTargetPixels"
  | "renderFullscreenQuad"
>;

const makeFrameCopier =
  ({ copyFramebufferToTexture }: BackendOps): GpuRendererService["copyFramebufferToTexture"] =>
  (texture, region = {}) => {
    if (Predicate.isUndefined(copyFramebufferToTexture)) {
      return Effect.void;
    }
    return copyFramebufferToTexture(texture, region);
  };

const buildBaseTargetControls = (ops: BackendOps): BaseTargetSlice => ({
  copyFramebufferToTexture: makeFrameCopier(ops),
  getNativeDevice: Effect.succeed(ops.nativeDevice ?? Option.none()),
  setRenderTarget: (target) =>
    Effect.sync(() => {
      ops.state.setActiveRenderTarget(Option.fromNullishOr(target));
    }),
  getRenderTarget: Effect.sync(() => ops.state.getActiveRenderTarget()),
  setViewport: (rect) =>
    Effect.sync(() => {
      ops.state.setActiveViewport(Option.fromNullishOr(rect));
    }),
  readRenderTargetPixels: makeReadTargetPixels(ops),
  renderFullscreenQuad: makeFullscreenQuadRunner(ops),
});

const makePmremHost = (
  ops: BackendOps,
  streaming: Pick<GpuRendererService, "initTexture" | "uploadTextureRegion">,
): PmremRenderHost => {
  const base = buildBaseTargetControls(ops);
  return {
    ...base,
    getBackendInfo: buildBackendQueries(ops).getBackendInfo,
    getViewport: Effect.sync(() => ops.state.getActiveViewport()),
    readRenderTargetPixels: (rt) => base.readRenderTargetPixels(rt),
    writeCubeFace: ops.writeCubeFace ?? ((): Effect.Effect<void> => Effect.void),
    ...streaming,
  };
};

const buildTargetControls = (
  ops: BackendOps,
  host: PmremRenderHost,
  drawScene: GpuRendererService["renderScene"],
): BaseTargetSlice &
  Pick<
    GpuRendererService,
    | "cubeFromEquirectangular"
    | "pmremFromScene"
    | "pmremFromCubemap"
    | "pmremFromEquirectangular"
    | "updateCubeCamera"
  > => {
  const base = buildBaseTargetControls(ops);
  const renderScene = (input: SceneRenderInput): ReturnType<typeof drawScene> =>
    withClearing(ops.state, EVERY_PART, drawScene(input));
  return {
    ...base,
    updateCubeCamera: (camera, input) =>
      executeCubeCamera(host, camera, {
        input,
        renderScene,
        environments: ops.state.environments,
      }),
    cubeFromEquirectangular: (target, texture) =>
      executeEquirectToCube(host, target, texture).pipe(
        Effect.andThen(
          Effect.sync(() => {
            ops.state.environments.expire(target.texture);
          }),
        ),
      ),
    pmremFromCubemap: (cubemap, options) => executePmremFromMap(host, cubemap, options),
    pmremFromEquirectangular: (texture, options) => executePmremFromMap(host, texture, options),
    pmremFromScene: (
      sceneInput: SceneRenderInput,
      options?: PmremOptions,
    ): Effect.Effect<CubeRenderTargetHandle> =>
      executePmremFromScene(host, { input: sceneInput, renderScene }, options),
  };
};

const buildStreamingControls = (
  ops: BackendOps,
): Pick<
  GpuRendererService,
  "initTexture" | "uploadTextureRegion" | "dispatchCompute" | "dispatchComputeBatch"
> => ({
  initTexture: (texture): Effect.Effect<void> => {
    if (Predicate.isNotUndefined(ops.initTexture)) {
      return ops.initTexture(texture);
    }
    return Effect.void;
  },
  uploadTextureRegion: (texture, region): Effect.Effect<void> => {
    if (Predicate.isNotUndefined(ops.uploadTextureRegion)) {
      return ops.uploadTextureRegion(texture, region);
    }
    return Effect.void;
  },
  dispatchCompute: (input): Effect.Effect<void> =>
    runPassWithInspector(
      ops.state,
      {
        name: "compute",
        dims: { width: input.workgroups[X_OFFSET], height: input.workgroups[Y_OFFSET] },
      },
      ops.dispatchCompute(input),
    ),
  dispatchComputeBatch: (passes): Effect.Effect<void> => {
    if (Predicate.isUndefined(ops.dispatchComputeBatch)) {
      return Effect.void;
    }
    return runPassWithInspector(
      ops.state,
      { name: "compute", dims: computeBatchDims(passes) },
      ops.dispatchComputeBatch(passes),
    );
  },
});

const makeRenderSceneRunner =
  (
    ops: BackendOps,
    statsRef: Ref.Ref<RenderStats>,
    draw: ReturnType<typeof makeScreenRenderer<FrameDrawCounts>>,
  ): GpuRendererService["renderScene"] =>
  (input) =>
    runPassWithInspector(ops.state, { name: "scene" }, draw(input)).pipe(
      Effect.tap(() => storeCubeFace(ops, ops.state.getActiveRenderTarget())),
      Effect.flatMap((res) =>
        Ref.updateAndGet(statsRef, (prev) => {
          if (ops.state.getFrameAutoUpdate()) {
            ops.state.advanceFrame(NOTHING);
          }
          return {
            frame: prev.frame + STEP,
            drawCalls: res.drawCalls,
            triangles: res.triangles,
            instances: res.instances ?? res.drawCalls,
            backend: ops.backend,
          };
        }),
      ),
    );

const assembleService = (ops: BackendOps, statsRef: Ref.Ref<RenderStats>): GpuRendererService => {
  const telemetry = buildTelemetryControls(ops, statsRef);
  const streaming = buildStreamingControls(ops);
  const host = makePmremHost(ops, streaming);
  const prepare = makeScenePreparer(ops, host);
  const paint = makeScreenRenderer(ops);
  const draw = makeRenderSceneRunner(ops, statsRef, paint);
  const renderSceneFn: GpuRendererService["renderScene"] = (given) =>
    prepare(given).pipe(Effect.flatMap(draw));
  const advanceFrame = (): Effect.Effect<number> => telemetry.updateFrame(NOTHING);
  return {
    backend: ops.backend,
    gpuClock: ops.gpuClock ?? Option.none(),
    ...buildCanvasControls(ops),
    ...makeClearControls(ops, paint),
    setDrawOrder: (order) =>
      Effect.sync(() => {
        ops.state.ordering.choose(order);
      }),
    renderBundle: (bundle: RenderBundleDescriptor): Effect.Effect<RenderStats> =>
      Ref.updateAndGet(statsRef, (prev) => ({
        frame: prev.frame + STEP,
        drawCalls: bundle.commands.length,
        triangles: countBundleTriangles(bundle),
        instances: countBundleInstances(bundle),
        backend: ops.backend,
      })),
    renderScene: renderSceneFn,
    readPixels: ops.readPixels,
    compileAsync: ops.compileAsync,
    toneMapPixel: (red, green, blue): readonly [number, number, number] => {
      const mapped = applyToneMapping(
        ops.state.getToneMapping(),
        { red, green, blue },
        ops.state.getToneMappingExposure(),
      );
      return [mapped.red, mapped.green, mapped.blue];
    },
    getStats: Ref.get(statsRef),
    ...buildTargetControls(ops, host, renderSceneFn),
    ...streaming,
    ...telemetry,
    sketchPipelines: (sketch) => ops.state.prewarm.sketchPipelines(sketch, advanceFrame),
    drawAhead: (ahead, sweep) => ops.state.prewarm.drawAhead(ahead, sweep),
    finishDraws: ops.state.prewarm.finishDraws(advanceFrame),
  };
};

export const makeBackendService = (ops: BackendOps): Effect.Effect<GpuRendererService> =>
  Ref.make<RenderStats>({
    frame: 0,
    drawCalls: 0,
    triangles: 0,
    instances: 0,
    backend: ops.backend,
  }).pipe(Effect.map((statsRef) => assembleService(ops, statsRef)));
