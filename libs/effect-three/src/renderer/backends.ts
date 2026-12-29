import { Context, Effect, Layer, Predicate, Ref } from "effect";
import type { Fiber, Scope } from "effect";

import { ONE, TWO, ZERO } from "#/numbers/index.ts";
import type {
  BackendKind,
  RenderBundleDescriptor,
  RenderStats,
  ToneMappingKind,
  XrSessionMode,
} from "#/types/index.ts";

import { countBundleTriangles } from "./commands.ts";
import { applyToneMapping } from "./tone-mapping.ts";

/** @hime5 effect-three.renderer.backends.config */
export interface RendererConfig {
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  readonly toneMapping: ToneMappingKind;
  readonly toneMappingExposure: number;
  readonly preserveDrawingBuffer: boolean;
}

/** @hime5 effect-three.renderer.backends.canvas-mount */
export interface CanvasMount {
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  readonly isDisposed: Effect.Effect<boolean>;
}

/** @hime5 effect-three.renderer.backends.xr-state */
export interface WebXrState {
  readonly supported: boolean;
  readonly active: boolean;
  readonly mode: XrSessionMode;
}

/** @hime5 effect-three.renderer.backends.xr-manager */
export interface WebXrManager {
  readonly getState: Effect.Effect<WebXrState>;
  readonly requestSession: (mode: XrSessionMode) => Effect.Effect<WebXrState>;
  readonly endSession: Effect.Effect<WebXrState>;
}

/** @hime5 effect-three.renderer.backends.service */
export interface GpuRendererService {
  readonly backend: BackendKind;
  readonly renderBundle: (bundle: RenderBundleDescriptor) => Effect.Effect<RenderStats>;
  readonly compileAsync: (shaderSource: string) => Effect.Effect<Fiber.Fiber<number>>;
  readonly toneMapPixel: (
    red: number,
    green: number,
    blue: number,
  ) => readonly [number, number, number];
  readonly getStats: Effect.Effect<RenderStats>;
}

export class GpuRenderer extends Context.Service<GpuRenderer, GpuRendererService>()(
  "@r_masseater/effect-three/renderer/backends/GpuRenderer",
) {}

export const hasWebGpu = (): boolean =>
  typeof navigator !== "undefined" && "gpu" in navigator && Predicate.isNotUndefined(navigator.gpu);

export const hasWebXr = (): boolean => typeof navigator !== "undefined" && "xr" in navigator;

export const detectGpuBackend = (): BackendKind => {
  if (hasWebGpu()) {
    return "webgpu";
  }
  if (typeof document !== "undefined") {
    return "webgl2";
  }
  return "headless";
};

export const createWebXrManager = (mode: XrSessionMode = "immersive-vr"): WebXrState => ({
  supported: hasWebXr(),
  active: false,
  mode,
});

export const makeWebXrManager = (
  mode: XrSessionMode = "immersive-vr",
): Effect.Effect<WebXrManager> =>
  Effect.gen(function* initXr() {
    const stateRef = yield* Ref.make<WebXrState>(createWebXrManager(mode));
    return {
      getState: Ref.get(stateRef),
      requestSession: (nextMode: XrSessionMode): Effect.Effect<WebXrState> =>
        Ref.updateAndGet(stateRef, (prev) => ({
          supported: prev.supported,
          active: prev.supported,
          mode: nextMode,
        })),
      endSession: Ref.updateAndGet(stateRef, (prev) => ({ ...prev, active: false })),
    };
  });

const positiveOrOne = (val: number): number => {
  if (!Number.isFinite(val) || val <= ZERO) {
    return ONE;
  }
  return Math.max(ONE, Math.trunc(val));
};

export const defaultRendererConfig = (
  options: Readonly<Partial<RendererConfig>> = {},
): RendererConfig => ({
  width: positiveOrOne(options.width ?? ONE),
  height: positiveOrOne(options.height ?? ONE),
  pixelRatio: Math.max(Number.EPSILON, options.pixelRatio ?? ONE),
  toneMapping: options.toneMapping ?? "none",
  toneMappingExposure: Math.max(ZERO, options.toneMappingExposure ?? ONE),
  preserveDrawingBuffer: options.preserveDrawingBuffer ?? false,
});

export const mountCanvas = (
  config: RendererConfig,
): Effect.Effect<CanvasMount, never, Scope.Scope> =>
  Effect.gen(function* mount() {
    const disposedRef = yield* Ref.make(false);
    yield* Effect.acquireRelease(
      Effect.sync(() => ({
        width: config.width,
        height: config.height,
        pixelRatio: config.pixelRatio,
      })),
      () => Ref.set(disposedRef, true),
    );
    return {
      width: config.width,
      height: config.height,
      pixelRatio: config.pixelRatio,
      isDisposed: Ref.get(disposedRef),
    };
  });

const countBundleInstances = (bundle: RenderBundleDescriptor): number => {
  let total = ZERO;
  for (const cmd of bundle.commands) {
    total += cmd.instanceCount;
  }
  return total;
};

const compileShaderAsync = (shaderSource: string): Effect.Effect<Fiber.Fiber<number>> =>
  Effect.forkChild(Effect.sync(() => shaderSource.length));

const mapPixelWithConfig = (
  config: RendererConfig,
  rgb: readonly [number, number, number],
): readonly [number, number, number] => {
  const mapped = applyToneMapping(
    config.toneMapping,
    { red: rgb[ZERO], green: rgb[ONE], blue: rgb[TWO] },
    config.toneMappingExposure,
  );
  return [mapped.red, mapped.green, mapped.blue];
};

const makeRendererService = (
  backend: BackendKind,
  config: RendererConfig,
): Effect.Effect<GpuRendererService> =>
  Effect.gen(function* initService() {
    const statsRef = yield* Ref.make<RenderStats>({
      frame: ZERO,
      drawCalls: ZERO,
      triangles: ZERO,
      instances: ZERO,
      backend,
    });
    const renderBundle = (bundle: RenderBundleDescriptor): Effect.Effect<RenderStats> =>
      Ref.updateAndGet(statsRef, (prev) => ({
        frame: prev.frame + ONE,
        drawCalls: bundle.commands.length,
        triangles: countBundleTriangles(bundle),
        instances: countBundleInstances(bundle),
        backend,
      }));
    return {
      backend,
      renderBundle,
      compileAsync: compileShaderAsync,
      toneMapPixel: (red: number, green: number, blue: number) =>
        mapPixelWithConfig(config, [red, green, blue]),
      getStats: Ref.get(statsRef),
    };
  });

export const makeRendererLayer = (
  backend: BackendKind,
  options: Readonly<Partial<RendererConfig>> = {},
): Layer.Layer<GpuRenderer> =>
  Layer.effect(GpuRenderer, makeRendererService(backend, defaultRendererConfig(options)));

export const webGpuBackendLive = (
  options: Readonly<Partial<RendererConfig>> = {},
): Layer.Layer<GpuRenderer> => makeRendererLayer("webgpu", options);

export const webGl2BackendLive = (
  options: Readonly<Partial<RendererConfig>> = {},
): Layer.Layer<GpuRenderer> => makeRendererLayer("webgl2", options);

export const headlessBackendLive = (
  options: Readonly<Partial<RendererConfig>> = {},
): Layer.Layer<GpuRenderer> => makeRendererLayer("headless", options);
