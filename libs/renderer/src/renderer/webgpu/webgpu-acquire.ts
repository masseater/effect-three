import { WHOLE } from "@effect-three/numbers";
import {
  Array as EffArray,
  Effect,
  Function as EffFunction,
  Option,
  Predicate,
  flow,
  pipe,
} from "effect";
import type { Scope } from "effect";

import type { DeviceLostInfo } from "#/renderer/contract.ts";
import { combineFlags } from "#/renderer/flag-bits.ts";
import { RendererError } from "#/renderer/scene-input/index.ts";
import type {
  RendererConfig,
  WebGpuCanvasContextLike,
  WebGpuDeviceLike,
  WebGpuNativeDeviceLike,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "#/renderer/scene-input/index.ts";
import { detectEmulatedRenderer } from "#/renderer/targets/index.ts";
import type { BackendInfo } from "#/types.ts";

import { bridgeGpuDevice, bridgeNativeDevice, isNativeGpuDevice } from "./native/index.ts";
import { GPU_TEX_COPY_SRC, GPU_TEX_RENDER_ATTACHMENT } from "./webgpu-texture-usage.ts";

/** @hime5 effect-three.renderer.webgpu-acquire.acquired */
export interface AcquiredWebGpu {
  readonly device: WebGpuDeviceLike;
  readonly wrapSwapTexture: (tex: WebGpuTextureLike) => WebGpuTextureLike;
  readonly gpuContext: Option.Option<WebGpuCanvasContextLike>;
  readonly format: WebGpuTextureFormat;
  readonly nativeDevice: Option.Option<GPUDevice>;
}

export const isGpuCanvasContext = Predicate.compose(
  Predicate.isObject,
  (value): value is WebGpuCanvasContextLike & typeof value =>
    "configure" in value && "getCurrentTexture" in value,
);

/** @hime5 effect-three.renderer.webgpu-acquire.canvas-look */
interface CanvasLook {
  readonly format: WebGpuTextureFormat;
  readonly alpha?: boolean | undefined;
}

type CanvasAlphaMode = NonNullable<
  Parameters<WebGpuCanvasContextLike["configure"]>[0]["alphaMode"]
>;

const alphaModeOf = ({ alpha = true }: CanvasLook): CanvasAlphaMode => {
  if (alpha) {
    return "premultiplied";
  }
  return "opaque";
};

export const configureGpuContext = (
  ctx: WebGpuCanvasContextLike,
  device: WebGpuNativeDeviceLike | WebGpuDeviceLike,
  look: CanvasLook,
): void => {
  if (isNativeGpuDevice(device)) {
    ctx.configure({
      device,
      format: look.format,
      usage: combineFlags([GPU_TEX_RENDER_ATTACHMENT, GPU_TEX_COPY_SRC]),
      alphaMode: alphaModeOf(look),
    });
  }
};

const isDomCanvas = (
  canvas: NonNullable<RendererConfig["canvas"]>,
): canvas is HTMLCanvasElement | OffscreenCanvas =>
  (typeof HTMLCanvasElement !== "undefined" && canvas instanceof HTMLCanvasElement) ||
  (typeof OffscreenCanvas !== "undefined" && canvas instanceof OffscreenCanvas);

const resizeDomCanvasForConfig = (config: RendererConfig): void => {
  if (Predicate.isNotUndefined(config.canvas) && isDomCanvas(config.canvas)) {
    config.canvas.width = Math.max(WHOLE, Math.round(config.width * config.pixelRatio));
    config.canvas.height = Math.max(WHOLE, Math.round(config.height * config.pixelRatio));
  }
};

const resolveCanvasGpuContext = (
  config: RendererConfig,
  device: WebGpuNativeDeviceLike | WebGpuDeviceLike,
  format: WebGpuTextureFormat,
): Option.Option<WebGpuCanvasContextLike> => {
  resizeDomCanvasForConfig(config);
  if (Predicate.isNotUndefined(config.gpuContext)) {
    configureGpuContext(config.gpuContext, device, { ...config, format });
    return Option.some(config.gpuContext);
  }
  if (Predicate.isNotUndefined(config.canvas)) {
    const raw: unknown = config.canvas.getContext("webgpu");
    if (isGpuCanvasContext(raw)) {
      configureGpuContext(raw, device, { ...config, format });
      return Option.some(raw);
    }
  }
  return Option.none();
};

const navigatorGpu: Effect.Effect<Option.Option<GPU>> = Effect.sync(() => {
  if (
    typeof navigator !== "undefined" &&
    "gpu" in navigator &&
    Predicate.isNotUndefined(navigator.gpu)
  ) {
    return Option.some(navigator.gpu);
  }
  return Option.none();
});

/** @hime5 effect-three.renderer.webgpu-acquire.wanted-features */
const WANTED_FEATURES: readonly GPUFeatureName[] = [
  "timestamp-query",
  "float32-filterable",
  "float32-blendable",
  "rg11b10ufloat-renderable",
  "depth32float-stencil8",
  "depth-clip-control",
  "indirect-first-instance",
  "shader-f16",
  "bgra8unorm-storage",
  "clip-distances",
  "dual-source-blending",
  "subgroups",
  "texture-compression-bc",
  "texture-compression-etc2",
  "texture-compression-astc",
];

const adapterHasFeature = (adapter: GPUAdapter, name: GPUFeatureName): boolean =>
  "features" in adapter &&
  Predicate.isObject(adapter.features) &&
  "has" in adapter.features &&
  adapter.features.has(name);

const supportedFeatures = (adapter: GPUAdapter): GPUFeatureName[] =>
  pipe(
    WANTED_FEATURES,
    EffArray.filter((name) => adapterHasFeature(adapter, name)),
  );

const acquireOwnedDevice = (
  adapter: GPUAdapter,
): Effect.Effect<GPUDevice, RendererError, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.tryPromise({
      try: () => adapter.requestDevice({ requiredFeatures: supportedFeatures(adapter) }),
      catch: (cause) => RendererError.make({ backend: "webgpu", message: String(cause) }),
    }),
    (device) =>
      Effect.sync(() => {
        device.destroy();
      }),
  );

const resolvePreferredCanvasFormat = (
  gpu: GPU,
  explicit?: WebGpuTextureFormat,
): WebGpuTextureFormat => {
  if (Predicate.isNotUndefined(explicit)) {
    return explicit;
  }
  if (gpu.getPreferredCanvasFormat() === "bgra8unorm") {
    return "bgra8unorm";
  }
  return "rgba8unorm";
};

const wrapBrowserDevice = (
  nativeDevice: GPUDevice,
  config: RendererConfig,
  format: WebGpuTextureFormat,
): AcquiredWebGpu => ({
  ...bridgeNativeDevice(nativeDevice),
  gpuContext: resolveCanvasGpuContext(config, nativeDevice, format),
  format,
  nativeDevice: Option.some(nativeDevice),
});

const requestBrowserDevice = Effect.fn(function* requestBrowserDevice(
  config: RendererConfig,
): Effect.fn.Return<Option.Option<AcquiredWebGpu>, RendererError, Scope.Scope> {
  const gpuOpt = yield* navigatorGpu;
  if (Option.isNone(gpuOpt)) {
    return Option.none();
  }
  const gpu = gpuOpt.value;
  const adapter = yield* Effect.tryPromise({
    try: () =>
      gpu.requestAdapter({ powerPreference: config.powerPreference ?? "high-performance" }),
    catch: (cause) => RendererError.make({ backend: "webgpu", message: String(cause) }),
  });
  if (Predicate.isNull(adapter)) {
    return Option.none();
  }
  const nativeDevice = yield* acquireOwnedDevice(adapter);
  const format = resolvePreferredCanvasFormat(gpu, config.gpuFormat);
  return Option.some(wrapBrowserDevice(nativeDevice, config, format));
});

export const acquireWebGpu = (
  config: RendererConfig,
): Effect.Effect<Option.Option<AcquiredWebGpu>, RendererError, Scope.Scope> => {
  if (Predicate.isNotUndefined(config.gpuDevice)) {
    const format = config.gpuFormat ?? "rgba8unorm";
    const bridged = bridgeGpuDevice(config.gpuDevice);
    if (Option.isNone(bridged)) {
      return Effect.fail(
        RendererError.make({
          backend: "webgpu",
          message: "Unsupported WebGPU device implementation",
        }),
      );
    }
    let nativeOpt: Option.Option<GPUDevice> = Option.none();
    if (isNativeGpuDevice(config.gpuDevice)) {
      nativeOpt = Option.some(config.gpuDevice);
    }
    return Effect.succeedSome({
      ...bridged.value,
      gpuContext: resolveCanvasGpuContext(config, config.gpuDevice, format),
      format,
      nativeDevice: nativeOpt,
    });
  }
  return requestBrowserDevice(config);
};

const readAdapterMeta = (raw: WebGpuDeviceLike["adapterInfo"]): BackendInfo["adapter"] => {
  if (Predicate.isUndefined(raw)) {
    return { vendor: "", architecture: "", description: "webgpu", isFallbackAdapter: false };
  }
  return {
    vendor: raw.vendor ?? "",
    architecture: raw.architecture ?? "",
    description: raw.description ?? "webgpu",
    isFallbackAdapter: raw.isFallbackAdapter === true,
  };
};

export const readGpuBackendInfo = (device: WebGpuDeviceLike): BackendInfo => {
  const adapter = readAdapterMeta(device.adapterInfo);
  return {
    backend: "webgpu",
    isWebGpu: true,
    isEmulated: adapter.isFallbackAdapter || detectEmulatedRenderer(adapter.description),
    coordinateSystem: "webgpu",
    hasTimestampQueries: device.hasTimestampQueries === true,
    adapter,
  };
};

const watchDeviceLost = flow(
  (lost: Promise<DeviceLostInfo>, handler: (info: DeviceLostInfo) => void) =>
    Effect.promise(() => lost).pipe(
      Effect.flatMap((info) =>
        Effect.sync(() => {
          handler(info);
        }),
      ),
    ),
  Effect.runFork,
);

export const listenDeviceLost = (
  lostPromise: Promise<DeviceLostInfo> | undefined,
  handler: (info: DeviceLostInfo) => void,
): (() => void) => {
  if (Predicate.isUndefined(lostPromise)) {
    return EffFunction.constVoid;
  }
  const watching = watchDeviceLost(lostPromise, handler);
  return (): void => {
    watching.interruptUnsafe();
  };
};
