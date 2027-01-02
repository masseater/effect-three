import { ONE, ZERO } from "@effect-three/core/numbers";
import {
  Array as EffArray,
  Effect,
  Function as EffFunction,
  Option,
  Predicate,
  pipe,
} from "effect";
import type { Scope } from "effect";

import type { BackendInfo, DeviceLostInfo, RenderTargetHandle } from "#/types.ts";

import { detectEmulatedRenderer } from "./backend-shared.ts";
import { RendererError, combineFlags } from "./scene-types.ts";
import type {
  RendererConfig,
  WebGpuCanvasContextLike,
  WebGpuDeviceLike,
  WebGpuNativeDeviceLike,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "./scene-types.ts";
import { DEPTH_FORMATS, resolveGpuTextureFormat } from "./texture-formats.ts";
import { isNativeGpuDevice, wrapNativeGpuDevice } from "./webgpu-native-bridge.ts";
import { GPU_TEX_BINDING, GPU_TEX_COPY_SRC, GPU_TEX_RENDER_ATTACHMENT } from "./webgpu-pack.ts";

export { createFallbackTextureByKind, createGpuSamplerForDescriptor } from "./webgpu-samplers.ts";

/** @hime5 effect-three.renderer.webgpu-acquire.acquired */
export interface AcquiredWebGpu {
  readonly device: WebGpuDeviceLike;
  readonly wrapSwapTexture: (tex: WebGpuTextureLike) => WebGpuTextureLike;
  readonly gpuContext: Option.Option<WebGpuCanvasContextLike>;
  readonly format: WebGpuTextureFormat;
  readonly nativeDevice: Option.Option<GPUDevice>;
}

/** @hime5 effect-three.renderer.webgpu-acquire.targets */
export interface GpuRenderTargets {
  readonly width: number;
  readonly height: number;
  readonly format: WebGpuTextureFormat;
  readonly colorTexture: WebGpuTextureLike;
  readonly depthTexture: WebGpuTextureLike;
}

/** @hime5 effect-three.renderer.webgpu-acquire.custom-rt */
export interface GpuCustomRenderTarget {
  readonly id: string;
  readonly version: number;
  readonly width: number;
  readonly height: number;
  readonly colorTextures: readonly WebGpuTextureLike[];
  readonly colorFormats: readonly WebGpuTextureFormat[];
  readonly depthTexture: Option.Option<WebGpuTextureLike>;
  readonly depthFormat: Option.Option<WebGpuTextureFormat>;
  readonly registeredIds: readonly string[];
  readonly isDestroyed: () => boolean;
  readonly destroy: () => void;
}

export const isGpuCanvasContext = (value: unknown): value is WebGpuCanvasContextLike =>
  Predicate.isObject(value) && "configure" in value && "getCurrentTexture" in value;

export const configureGpuContext = (
  ctx: WebGpuCanvasContextLike,
  device: WebGpuNativeDeviceLike | WebGpuDeviceLike,
  format: WebGpuTextureFormat,
): void => {
  if (isNativeGpuDevice(device)) {
    ctx.configure({
      device,
      format,
      usage: combineFlags([GPU_TEX_RENDER_ATTACHMENT, GPU_TEX_COPY_SRC]),
      alphaMode: "opaque",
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
    config.canvas.width = Math.max(ONE, Math.round(config.width * config.pixelRatio));
    config.canvas.height = Math.max(ONE, Math.round(config.height * config.pixelRatio));
  }
};

const resolveCanvasGpuContext = (
  config: RendererConfig,
  device: WebGpuNativeDeviceLike | WebGpuDeviceLike,
  format: WebGpuTextureFormat,
): Option.Option<WebGpuCanvasContextLike> => {
  resizeDomCanvasForConfig(config);
  if (Predicate.isNotUndefined(config.gpuContext)) {
    configureGpuContext(config.gpuContext, device, format);
    return Option.some(config.gpuContext);
  }
  if (Predicate.isNotUndefined(config.canvas)) {
    const raw: unknown = config.canvas.getContext("webgpu");
    if (isGpuCanvasContext(raw)) {
      configureGpuContext(raw, device, format);
      return Option.some(raw);
    }
  }
  return Option.none();
};

const readNavigatorGpu = (): Option.Option<GPU> => {
  if (
    typeof navigator !== "undefined" &&
    "gpu" in navigator &&
    Predicate.isNotUndefined(navigator.gpu)
  ) {
    return Option.some(navigator.gpu);
  }
  return Option.none();
};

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

const requestNativeDevice = (adapter: GPUAdapter): Promise<GPUDevice> =>
  adapter.requestDevice({
    requiredFeatures: pipe(
      WANTED_FEATURES,
      EffArray.filter((name) => adapterHasFeature(adapter, name)),
    ),
  });

const acquireOwnedDevice = (
  adapter: GPUAdapter,
): Effect.Effect<GPUDevice, RendererError, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.tryPromise({
      try: () => requestNativeDevice(adapter),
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
  ...wrapNativeGpuDevice(nativeDevice),
  gpuContext: resolveCanvasGpuContext(config, nativeDevice, format),
  format,
  nativeDevice: Option.some(nativeDevice),
});

const requestBrowserDevice = (
  config: RendererConfig,
): Effect.Effect<Option.Option<AcquiredWebGpu>, RendererError, Scope.Scope> =>
  Effect.gen(function* reqGpu() {
    const gpuOpt = readNavigatorGpu();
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
    const bridged = wrapNativeGpuDevice(config.gpuDevice);
    let nativeOpt: Option.Option<GPUDevice> = Option.none();
    if (isNativeGpuDevice(config.gpuDevice)) {
      nativeOpt = Option.some(config.gpuDevice);
    }
    return Effect.succeedSome({
      ...bridged,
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

export const listenDeviceLost = (
  lostPromise: Promise<DeviceLostInfo> | undefined,
  handler: (info: DeviceLostInfo) => void,
): (() => void) => {
  let active = true;
  if (Predicate.isNotUndefined(lostPromise)) {
    Effect.runFork(
      Effect.promise(() => lostPromise).pipe(
        Effect.tap((info) =>
          Effect.sync(() => {
            if (active) {
              handler(info);
            }
          }),
        ),
      ),
    );
  }
  return (): void => {
    active = false;
  };
};

export const createColorAndDepthTextures = (
  device: WebGpuDeviceLike,
  spec: Readonly<{
    width: number;
    height: number;
    format: WebGpuTextureFormat;
    depthFormat: WebGpuTextureFormat;
  }>,
): GpuRenderTargets => ({
  width: spec.width,
  height: spec.height,
  format: spec.format,
  colorTexture: device.createTexture({
    size: { width: spec.width, height: spec.height, depthOrArrayLayers: ONE },
    format: spec.format,
    usage: combineFlags([GPU_TEX_RENDER_ATTACHMENT, GPU_TEX_COPY_SRC, GPU_TEX_BINDING]),
  }),
  depthTexture: device.createTexture({
    size: { width: spec.width, height: spec.height, depthOrArrayLayers: ONE },
    format: spec.depthFormat,
    usage: combineFlags([GPU_TEX_RENDER_ATTACHMENT, GPU_TEX_COPY_SRC, GPU_TEX_BINDING]),
  }),
});

const buildCustomRtDepth = (
  device: WebGpuDeviceLike,
  rt: RenderTargetHandle,
): Readonly<{
  depthTexture: Option.Option<WebGpuTextureLike>;
  depthFormat: Option.Option<WebGpuTextureFormat>;
}> => {
  if (Option.isNone(rt.depthTexture)) {
    return { depthTexture: Option.none(), depthFormat: Option.none() };
  }
  let fmt: WebGpuTextureFormat = "depth24plus";
  if (DEPTH_FORMATS.has(rt.depthTexture.value.format)) {
    fmt = resolveGpuTextureFormat(rt.depthTexture.value.format);
  }
  return {
    depthFormat: Option.some(fmt),
    depthTexture: Option.some(
      device.createTexture({
        size: {
          width: rt.width,
          height: rt.height,
          depthOrArrayLayers: rt.depthTexture.value.depth,
        },
        format: fmt,
        usage: combineFlags([GPU_TEX_RENDER_ATTACHMENT, GPU_TEX_COPY_SRC, GPU_TEX_BINDING]),
      }),
    ),
  };
};

const collectRtRegisteredIds = (
  rt: RenderTargetHandle,
  hasColor: boolean,
  hasDepth: boolean,
): readonly string[] => {
  const keys: string[] = [];
  if (hasColor) {
    keys.push(rt.id, `${rt.id}-color`);
  }
  for (const att of rt.attachments) {
    keys.push(`${rt.id}-${att.name}`);
  }
  if (hasDepth) {
    keys.push(`${rt.id}-depth`);
    if (Option.isSome(rt.depthTexture) && rt.depthTexture.value.id !== `${rt.id}-depth`) {
      keys.push(rt.depthTexture.value.id);
    }
  }
  return keys;
};

export const buildCustomGpuRt = (
  device: WebGpuDeviceLike,
  rt: RenderTargetHandle,
): GpuCustomRenderTarget => {
  const colorTextures: WebGpuTextureLike[] = [];
  const colorFormats: WebGpuTextureFormat[] = [];
  for (const att of rt.attachments) {
    const fmt = resolveGpuTextureFormat(att.format);
    colorFormats.push(fmt);
    colorTextures.push(
      device.createTexture({
        size: { width: rt.width, height: rt.height, depthOrArrayLayers: ONE },
        format: fmt,
        usage: combineFlags([GPU_TEX_RENDER_ATTACHMENT, GPU_TEX_COPY_SRC, GPU_TEX_BINDING]),
      }),
    );
  }
  const depth = buildCustomRtDepth(device, rt);
  let destroyed = false;
  return {
    id: rt.id,
    version: rt.version,
    width: rt.width,
    height: rt.height,
    colorTextures,
    colorFormats,
    depthTexture: depth.depthTexture,
    depthFormat: depth.depthFormat,
    registeredIds: collectRtRegisteredIds(
      rt,
      colorTextures.length > ZERO,
      Option.isSome(depth.depthTexture),
    ),
    isDestroyed: (): boolean => destroyed,
    destroy: (): void => {
      if (destroyed) {
        return;
      }
      destroyed = true;
      for (const tex of colorTextures) {
        tex.destroy();
      }
      if (Option.isSome(depth.depthTexture)) {
        depth.depthTexture.value.destroy();
      }
    },
  };
};

export const makeDisposedRtStub = (rt: RenderTargetHandle): GpuCustomRenderTarget => ({
  id: rt.id,
  version: rt.version,
  width: rt.width,
  height: rt.height,
  colorTextures: [],
  colorFormats: [],
  depthTexture: Option.none(),
  depthFormat: Option.none(),
  registeredIds: [],
  isDestroyed: (): boolean => true,
  destroy: EffFunction.constVoid,
});

export type { ComputePipelineStore } from "./webgpu-ops.ts";
