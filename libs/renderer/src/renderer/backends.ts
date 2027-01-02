import { ONE, ZERO } from "@effect-three/core/numbers";
import { Context, Effect, Layer, Predicate, Ref } from "effect";
import type { Scope } from "effect";

import type { BackendKind, XrSessionMode } from "#/types.ts";

import { createHeadlessRendererService } from "./headless-backend.ts";
import type { GpuRendererService, RendererConfig, RendererError } from "./scene-types.ts";
import { createWebGl2RendererService } from "./webgl2-backend.ts";
import { createWebGpuRendererService } from "./webgpu-backend.ts";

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

const attachOptionalFlags = (
  base: RendererConfig,
  options: Readonly<Partial<RendererConfig>>,
): RendererConfig => {
  let out: RendererConfig = base;
  if (Predicate.isNotUndefined(options.antialias)) {
    out = { ...out, antialias: options.antialias };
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
      width: positiveOrOne(options.width ?? ONE),
      height: positiveOrOne(options.height ?? ONE),
      pixelRatio: Math.max(Number.EPSILON, options.pixelRatio ?? ONE),
      toneMapping: options.toneMapping ?? "none",
      toneMappingExposure: Math.max(ZERO, options.toneMappingExposure ?? ONE),
      preserveDrawingBuffer: options.preserveDrawingBuffer ?? false,
    },
    options,
  );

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
