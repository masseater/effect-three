import { NOTHING, WHOLE } from "@effect-three/numbers";
import { Context, Effect, Layer, Predicate, Ref } from "effect";
import type { Scope } from "effect";

import type { BackendKind } from "#/types.ts";

import { createHeadlessRendererService } from "./headless/index.ts";
import type { GpuRendererService, RendererConfig, RendererError } from "./scene-input/index.ts";
import type { XrSessionMode } from "./session-mode.ts";
import { createWebGl2RendererService } from "./webgl2/index.ts";
import { createWebGpuRendererService } from "./webgpu/index.ts";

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

export class GpuRenderer extends Context.Service<GpuRenderer, GpuRendererService>()(
  "@effect-three/renderer/renderer/backends/GpuRenderer",
) {}

export const hasWebGpu: Effect.Effect<boolean> = Effect.sync(
  () =>
    typeof navigator !== "undefined" &&
    "gpu" in navigator &&
    Predicate.isNotUndefined(navigator.gpu),
);

export const hasWebXr: Effect.Effect<boolean> = Effect.sync(
  () => typeof navigator !== "undefined" && "xr" in navigator,
);

export const detectGpuBackend: Effect.Effect<BackendKind> = hasWebGpu.pipe(
  Effect.map((supported): BackendKind => {
    if (supported) {
      return "webgpu";
    }
    if (typeof document === "undefined") {
      return "headless";
    }
    return "webgl2";
  }),
);

export const createWebXrManager = (
  mode: XrSessionMode = "immersive-vr",
): Effect.Effect<WebXrState> =>
  hasWebXr.pipe(Effect.map((supported) => ({ supported, active: false, mode })));

export const makeWebXrManager = Effect.fn(function* makeWebXrManager(
  mode: XrSessionMode = "immersive-vr",
): Effect.fn.Return<WebXrManager> {
  const initial = yield* createWebXrManager(mode);
  const stateRef = yield* Ref.make<WebXrState>(initial);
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
  if (!Number.isFinite(val) || val <= NOTHING) {
    return WHOLE;
  }
  return Math.max(WHOLE, Math.trunc(val));
};

const attachSampling = (
  base: RendererConfig,
  options: Readonly<Partial<RendererConfig>>,
): RendererConfig => {
  let out: RendererConfig = base;
  if (Predicate.isNotUndefined(options.antialias)) {
    out = { ...out, antialias: options.antialias };
  }
  if (Predicate.isNotUndefined(options.samples)) {
    out = { ...out, samples: options.samples };
  }
  return out;
};

const attachOptionalFlags = (
  base: RendererConfig,
  options: Readonly<Partial<RendererConfig>>,
): RendererConfig => {
  let out = attachSampling(base, options);
  if (Predicate.isNotUndefined(options.alpha)) {
    out = { ...out, alpha: options.alpha };
  }
  if (Predicate.isNotUndefined(options.stencil)) {
    out = { ...out, stencil: options.stencil };
  }
  if (Predicate.isNotUndefined(options.forceWebGl)) {
    out = { ...out, forceWebGl: options.forceWebGl };
  }
  if (Predicate.isNotUndefined(options.powerPreference)) {
    out = { ...out, powerPreference: options.powerPreference };
  }
  return out;
};

const attachOptionalTargets = (
  base: RendererConfig,
  options: Readonly<Partial<RendererConfig>>,
): RendererConfig => {
  let out = attachOptionalFlags(base, options);
  if (Predicate.isNotUndefined(options.canvas)) {
    out = { ...out, canvas: options.canvas };
  }
  if (Predicate.isNotUndefined(options.gpuDevice)) {
    out = { ...out, gpuDevice: options.gpuDevice };
  }
  if (Predicate.isNotUndefined(options.gpuContext)) {
    out = { ...out, gpuContext: options.gpuContext };
  }
  if (Predicate.isNotUndefined(options.gpuFormat)) {
    out = { ...out, gpuFormat: options.gpuFormat };
  }
  return out;
};

export const defaultRendererConfig = (
  options: Readonly<Partial<RendererConfig>> = {},
): RendererConfig =>
  attachOptionalTargets(
    {
      width: positiveOrOne(options.width ?? WHOLE),
      height: positiveOrOne(options.height ?? WHOLE),
      pixelRatio: Math.max(Number.EPSILON, options.pixelRatio ?? WHOLE),
      toneMapping: options.toneMapping ?? "none",
      toneMappingExposure: Math.max(NOTHING, options.toneMappingExposure ?? WHOLE),
      preserveDrawingBuffer: options.preserveDrawingBuffer ?? false,
    },
    options,
  );

export const mountCanvas = Effect.fn(function* mountCanvas(
  config: RendererConfig,
): Effect.fn.Return<CanvasMount, never, Scope.Scope> {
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

const makeRendererService = (
  backend: BackendKind,
  config: RendererConfig,
): Effect.Effect<GpuRendererService, RendererError, Scope.Scope> => {
  if (backend === "webgpu" && config.forceWebGl !== true) {
    return createWebGpuRendererService(config);
  }
  if (backend === "webgl2" || config.forceWebGl === true) {
    return createWebGl2RendererService(config);
  }
  return createHeadlessRendererService("headless", config);
};

export const makeRendererLayer = (
  backend: BackendKind,
  options: Readonly<Partial<RendererConfig>> = {},
): Layer.Layer<GpuRenderer, RendererError> =>
  Layer.effect(GpuRenderer, makeRendererService(backend, defaultRendererConfig(options)));

export const webGpuBackendLive = (
  options: Readonly<Partial<RendererConfig>> = {},
): Layer.Layer<GpuRenderer, RendererError> =>
  Layer.effect(GpuRenderer, createWebGpuRendererService(defaultRendererConfig(options)));

export const webGl2BackendLive = (
  options: Readonly<Partial<RendererConfig>> = {},
): Layer.Layer<GpuRenderer, RendererError> =>
  Layer.effect(GpuRenderer, createWebGl2RendererService(defaultRendererConfig(options)));

export const headlessBackendLive = (
  options: Readonly<Partial<RendererConfig>> = {},
): Layer.Layer<GpuRenderer> =>
  Layer.effect(
    GpuRenderer,
    createHeadlessRendererService("headless", defaultRendererConfig(options)),
  );
