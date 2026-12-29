import { ONE, ZERO } from "@effect-three/core/numbers";
import { Effect, Option, Predicate, Ref } from "effect";
import type { Fiber } from "effect";

import type {
  BackendInfo,
  BackendKind,
  CubeRenderTargetHandle,
  DeviceLostInfo,
  FrameInfo,
  MaterialInput,
  PassTimingEntry,
  ProfileResult,
  RenderBundleDescriptor,
  RenderInspector,
  RenderStats,
  RenderTargetHandle,
  RgbColor,
  ShadowFilterKind,
  TextureInput,
  TextureRegionUpload,
  ToneMappingKind,
  ViewportRect,
} from "#/types.ts";

import { computePassToDispatch, createCanvasTargetHandle } from "./canvas-targets.ts";
import { countBundleTriangles } from "./commands.ts";
import { executePmremFromScene } from "./pmrem-pass.ts";
import {
  currentTimestampMs,
  defaultBackendInfoForKind,
  runPassWithInspector,
} from "./renderer-runtime-state.ts";
import type { RendererRuntimeState } from "./renderer-runtime-state.ts";
import type {
  CanvasSurface,
  CanvasTargetHandle,
  ComputeDispatchInput,
  ComputePassHandle,
  GpuRendererService,
  PixelReadRegion,
  PmremOptions,
  SceneRenderInput,
} from "./scene-types.ts";
import { countBundleInstances } from "./scene-utils.ts";
import { applyToneMapping } from "./tone-mapping.ts";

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
  readonly readRenderTargetPixels?: (
    target: RenderTargetHandle,
    region?: PixelReadRegion,
  ) => Effect.Effect<Uint8Array>;
  readonly renderFullscreenQuad?: (
    target: RenderTargetHandle | null,
    material: MaterialInput,
  ) => Effect.Effect<void>;
  readonly resolvePassTimings?: Effect.Effect<void>;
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

const makeCanvasSizing = (
  ops: BackendOps,
): Pick<
  GpuRendererService,
  "setSize" | "setPixelRatio" | "getDrawingBufferSize" | "setClearColor"
> => ({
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
  getDrawingBufferSize: Effect.sync(() => ops.state.drawingBufferSize()),
  setClearColor: (color: RgbColor, alpha = ONE): Effect.Effect<void> =>
    Effect.sync(() => {
      ops.state.setClearColor(color, alpha);
    }),
});

const buildCanvasControls = (
  ops: BackendOps,
): Pick<
  GpuRendererService,
  | "domElement"
  | "createCanvasTarget"
  | "getCanvasTarget"
  | "setCanvasTarget"
  | "setSize"
  | "setPixelRatio"
  | "getDrawingBufferSize"
  | "setClearColor"
> => ({
  get domElement(): Option.Option<HTMLCanvasElement | OffscreenCanvas | CanvasSurface> {
    return ops.state.getActiveCanvasTarget().pipe(Option.map((target) => target.domElement));
  },
  createCanvasTarget: (canvas): Effect.Effect<CanvasTargetHandle> =>
    Effect.sync(() => {
      const target = createCanvasTargetHandle(canvas, {
        width: Math.max(ONE, canvas.width || ops.state.getWidth()),
        height: Math.max(ONE, canvas.height || ops.state.getHeight()),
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
  const profileFrame = <TVal>(
    run: Effect.Effect<TVal>,
  ): Effect.Effect<Readonly<{ value: TVal; profile: ProfileResult }>> =>
    Effect.gen(function* doProfileFrame() {
      const startIdx = state.getPassTimingsCount();
      const wasProfiling = state.isProfiling();
      state.setProfiling(true);
      const startMs = currentTimestampMs();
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
      const totalMs = Math.max(ZERO, currentTimestampMs() - startMs);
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
  | "setShadowMapEnabled"
  | "getBackendInfo"
  | "waitForGpuIdle"
  | "onDeviceLost"
  | "setInspector"
  | "profileFrame"
  | "profilePasses"
> => ({
  setFrameAutoUpdate: (enabled): Effect.Effect<void> =>
    Effect.sync(() => {
      ops.state.setFrameAutoUpdate(enabled);
    }),
  updateFrame: (delta = ZERO): Effect.Effect<number> =>
    Effect.sync(() => ops.state.advanceFrame(delta)),
  getFrameInfo: Ref.get(statsRef).pipe(
    Effect.map((stats): FrameInfo => ({
      frame: Math.max(stats.frame, ops.state.getFrameId()),
      drawCalls: stats.drawCalls,
      triangles: stats.triangles,
      instances: stats.instances,
      resourceLog: ops.state.getResourceLog(),
    })),
  ),
  setToneMapping: (kind: ToneMappingKind, exposure?: number): Effect.Effect<void> =>
    Effect.sync(() => {
      ops.state.setToneMapping(kind, exposure);
    }),
  setShadowMapEnabled: (enabled: boolean, filter?: ShadowFilterKind): Effect.Effect<void> =>
    Effect.sync(() => {
      ops.state.setShadowMapEnabled(enabled, filter);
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
    return runPassWithInspector(ops.state, spec, ops.renderFullscreenQuad(target, material));
  };

const buildBaseTargetControls = (
  ops: BackendOps,
): Pick<
  GpuRendererService,
  | "setRenderTarget"
  | "getRenderTarget"
  | "setViewport"
  | "readRenderTargetPixels"
  | "renderFullscreenQuad"
> => ({
  setRenderTarget: (target: RenderTargetHandle | null): Effect.Effect<void> =>
    Effect.sync(() => {
      ops.state.setActiveRenderTarget(Option.fromNullishOr(target));
    }),
  getRenderTarget: Effect.sync(() => ops.state.getActiveRenderTarget()),
  setViewport: (rect: ViewportRect | null): Effect.Effect<void> =>
    Effect.sync(() => {
      ops.state.setActiveViewport(Option.fromNullishOr(rect));
    }),
  readRenderTargetPixels: makeReadTargetPixels(ops),
  renderFullscreenQuad: makeFullscreenQuadRunner(ops),
});

const buildTargetControls = (
  ops: BackendOps,
  renderSceneFn: (input: SceneRenderInput) => Effect.Effect<RenderStats>,
  streaming: Pick<GpuRendererService, "initTexture" | "uploadTextureRegion">,
): Pick<
  GpuRendererService,
  | "setRenderTarget"
  | "getRenderTarget"
  | "setViewport"
  | "readRenderTargetPixels"
  | "renderFullscreenQuad"
  | "pmremFromScene"
> => {
  const base = buildBaseTargetControls(ops);
  const host = {
    ...base,
    getViewport: Effect.sync(() => ops.state.getActiveViewport()),
    renderScene: renderSceneFn,
    readRenderTargetPixels: (rt: RenderTargetHandle): Effect.Effect<Uint8Array> =>
      base.readRenderTargetPixels(rt),
    ...streaming,
  };
  return {
    ...base,
    pmremFromScene: (
      sceneInput: SceneRenderInput,
      options?: PmremOptions,
    ): Effect.Effect<CubeRenderTargetHandle> => executePmremFromScene(host, sceneInput, options),
  };
};

const computeBatchDims = (
  passes: readonly (ComputeDispatchInput | ComputePassHandle)[],
): Readonly<{ width: number; height: number }> => {
  for (const item of passes) {
    const parsed = computePassToDispatch(item);
    if (!parsed.disposed) {
      return { width: parsed.workgroups[ZERO], height: parsed.workgroups[ONE] };
    }
  }
  return { width: ONE, height: ONE };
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
      { name: "compute", dims: { width: input.workgroups[ZERO], height: input.workgroups[ONE] } },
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
  (ops: BackendOps, statsRef: Ref.Ref<RenderStats>): GpuRendererService["renderScene"] =>
  (input) =>
    runPassWithInspector(ops.state, { name: "scene" }, ops.renderScene(input)).pipe(
      Effect.flatMap((res) =>
        Ref.updateAndGet(statsRef, (prev) => {
          if (ops.state.getFrameAutoUpdate()) {
            ops.state.advanceFrame(ZERO);
          }
          return {
            frame: prev.frame + ONE,
            drawCalls: res.drawCalls,
            triangles: res.triangles,
            instances: res.instances ?? res.drawCalls,
            backend: ops.backend,
          };
        }),
      ),
    );

const assembleService = (ops: BackendOps, statsRef: Ref.Ref<RenderStats>): GpuRendererService => {
  const renderSceneFn = makeRenderSceneRunner(ops, statsRef);
  const telemetry = buildTelemetryControls(ops, statsRef);
  const streaming = buildStreamingControls(ops);
  const advanceFrame = (): Effect.Effect<number> => telemetry.updateFrame(ZERO);
  return {
    backend: ops.backend,
    ...buildCanvasControls(ops),
    renderBundle: (bundle: RenderBundleDescriptor): Effect.Effect<RenderStats> =>
      Ref.updateAndGet(statsRef, (prev) => ({
        frame: prev.frame + ONE,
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
    ...buildTargetControls(ops, renderSceneFn, streaming),
    ...streaming,
    ...telemetry,
    sketchPipelines: (draw) => ops.state.prewarm.sketchPipelines(draw, advanceFrame),
    drawAhead: (draw, sweep) => ops.state.prewarm.drawAhead(draw, sweep),
    finishDraws: ops.state.prewarm.finishDraws(advanceFrame),
  };
};

export const makeBackendService = (ops: BackendOps): Effect.Effect<GpuRendererService> =>
  Ref.make<RenderStats>({
    frame: ZERO,
    drawCalls: ZERO,
    triangles: ZERO,
    instances: ZERO,
    backend: ops.backend,
  }).pipe(Effect.map((statsRef) => assembleService(ops, statsRef)));
