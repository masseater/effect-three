import { BYTE_MAX, FOUR, ONE, SIX, ZERO } from "@effect-three/core/numbers";
import { Effect, Function as EffFunction, Option, Predicate } from "effect";
import type { Scope } from "effect";

import type {
  BackendInfo,
  DeviceLostInfo,
  RenderTargetHandle,
  TextureDescriptor,
} from "#/types.ts";

import { detectEmulatedRenderer } from "./backend-shared.ts";
import { RendererError, combineFlags } from "./scene-types.ts";
import type {
  RendererConfig,
  WebGpuAddressMode,
  WebGpuCanvasContextLike,
  WebGpuDeviceLike,
  WebGpuFilterMode,
  WebGpuNativeDeviceLike,
  WebGpuSamplerDescriptor,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "./scene-types.ts";
import {
  isDepthTextureFormat,
  resolveGpuCompareFunc,
  resolveGpuFilterParts,
  resolveGpuTextureFormat,
} from "./texture-formats.ts";
import { isNativeGpuDevice, wrapNativeGpuDevice } from "./webgpu-native-bridge.ts";
import {
  GPU_TEX_BINDING,
  GPU_TEX_COPY_DST,
  GPU_TEX_COPY_SRC,
  GPU_TEX_RENDER_ATTACHMENT,
} from "./webgpu-pack.ts";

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

const adapterHasTimestampQuery = (adapter: GPUAdapter): boolean =>
  "features" in adapter &&
  Predicate.isObject(adapter.features) &&
  "has" in adapter.features &&
  adapter.features.has("timestamp-query");

const requestNativeDevice = (adapter: GPUAdapter): Promise<GPUDevice> => {
  if (adapterHasTimestampQuery(adapter)) {
    return adapter.requestDevice({ requiredFeatures: ["timestamp-query"] });
  }
  return adapter.requestDevice();
};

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
  spec: Readonly<{ width: number; height: number; format: WebGpuTextureFormat }>,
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
    format: "depth24plus",
    usage: GPU_TEX_RENDER_ATTACHMENT,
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
  if (isDepthTextureFormat(rt.depthTexture.value.format)) {
    fmt = resolveGpuTextureFormat(rt.depthTexture.value.format);
  }
  return {
    depthFormat: Option.some(fmt),
    depthTexture: Option.some(
      device.createTexture({
        size: { width: rt.width, height: rt.height, depthOrArrayLayers: ONE },
        format: fmt,
        usage: combineFlags([GPU_TEX_RENDER_ATTACHMENT, GPU_TEX_BINDING]),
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
  for (const att of rt.attachments) {
    colorTextures.push(
      device.createTexture({
        size: { width: rt.width, height: rt.height, depthOrArrayLayers: ONE },
        format: resolveGpuTextureFormat(att.format),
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

/** @hime5 effect-three.renderer.webgpu-acquire.white-rgba */
const FALLBACK_WHITE_RGBA = new Uint8Array([BYTE_MAX, BYTE_MAX, BYTE_MAX, BYTE_MAX]);

const gpuAddressMode = (mode: TextureDescriptor["wrapS"]): WebGpuAddressMode => {
  if (mode === "mirrored-repeat") {
    return "mirror-repeat";
  }
  return mode;
};

const resolveSamplerFilters = (
  desc: TextureDescriptor,
): Readonly<{
  minFilter: WebGpuFilterMode;
  magFilter: WebGpuFilterMode;
  mipmapFilter: WebGpuFilterMode;
  maxAnisotropy: number;
}> => {
  if (isDepthTextureFormat(desc.format) && Option.isNone(desc.compareFunction)) {
    return {
      minFilter: "nearest",
      magFilter: "nearest",
      mipmapFilter: "nearest",
      maxAnisotropy: ONE,
    };
  }
  const minParts = resolveGpuFilterParts(desc.minFilter);
  const magParts = resolveGpuFilterParts(desc.magFilter);
  let maxAnisotropy = ONE;
  if (
    minParts.filter === "linear" &&
    magParts.filter === "linear" &&
    minParts.mipmap === "linear"
  ) {
    maxAnisotropy = Math.max(ONE, Math.trunc(desc.anisotropy));
  }
  return {
    minFilter: minParts.filter,
    magFilter: magParts.filter,
    mipmapFilter: minParts.mipmap,
    maxAnisotropy,
  };
};

export const createGpuSamplerForDescriptor = (
  device: WebGpuDeviceLike,
  desc: TextureDescriptor,
): object => {
  const base: WebGpuSamplerDescriptor = {
    addressModeU: gpuAddressMode(desc.wrapS),
    addressModeV: gpuAddressMode(desc.wrapT),
    addressModeW: gpuAddressMode(desc.wrapR),
    ...resolveSamplerFilters(desc),
  };
  if (Option.isSome(desc.compareFunction)) {
    return device.createSampler({
      ...base,
      compare: resolveGpuCompareFunc(desc.compareFunction.value),
    });
  }
  return device.createSampler(base);
};

const createFallbackLayeredGpuTexture = (
  device: WebGpuDeviceLike,
  layers: number,
): WebGpuTextureLike => {
  const texture = device.createTexture({
    size: { width: ONE, height: ONE, depthOrArrayLayers: layers },
    format: "rgba8unorm",
    usage: combineFlags([GPU_TEX_BINDING, GPU_TEX_COPY_DST]),
  });
  for (let layer = ZERO; layer < layers; layer += ONE) {
    device.queue.writeTexture(
      { texture, origin: [ZERO, ZERO, layer] },
      FALLBACK_WHITE_RGBA.buffer,
      { bytesPerRow: FOUR, rowsPerImage: ONE },
      { width: ONE, height: ONE, depthOrArrayLayers: ONE },
    );
  }
  return texture;
};

export const makeDisposedRtStub = (rt: RenderTargetHandle): GpuCustomRenderTarget => ({
  id: rt.id,
  version: rt.version,
  width: rt.width,
  height: rt.height,
  colorTextures: [],
  depthTexture: Option.none(),
  depthFormat: Option.none(),
  registeredIds: [],
  isDestroyed: (): boolean => true,
  destroy: EffFunction.constVoid,
});

export const createFallbackTextureByKind = (
  device: WebGpuDeviceLike,
  key: string,
): WebGpuTextureLike => {
  if (key === "cube") {
    return createFallbackLayeredGpuTexture(device, SIX);
  }
  if (key === "depth-compare") {
    return device.createTexture({
      size: { width: ONE, height: ONE, depthOrArrayLayers: ONE },
      format: "depth24plus",
      usage: combineFlags([GPU_TEX_BINDING, GPU_TEX_RENDER_ATTACHMENT]),
    });
  }
  return createFallbackLayeredGpuTexture(device, ONE);
};

export type { ComputePipelineStore } from "./webgpu-ops.ts";
