import { BYTE_MAX, FOUR, ONE, SIX, ZERO } from "@effect-three/core/numbers";
import { Option } from "effect";

import type { TextureDescriptor } from "#/types.ts";

import { combineFlags } from "./flag-bits.ts";
import type {
  WebGpuAddressMode,
  WebGpuDeviceLike,
  WebGpuFilterMode,
  WebGpuSamplerDescriptor,
  WebGpuTextureLike,
} from "./scene-types.ts";
import {
  isDepthTextureFormat,
  resolveGpuCompareFunc,
  resolveGpuFilterParts,
} from "./texture-formats.ts";
import { GPU_TEX_BINDING, GPU_TEX_COPY_DST, GPU_TEX_RENDER_ATTACHMENT } from "./webgpu-pack.ts";

/** @hime5 effect-three.renderer.webgpu-acquire.white-rgba */
const FALLBACK_WHITE_RGBA = new Uint8Array([BYTE_MAX, BYTE_MAX, BYTE_MAX, BYTE_MAX]);

/** @hime5 effect-three.renderer.webgpu-acquire.fallback-depth-layers */
const FALLBACK_DEPTH_LAYERS = { "depth-compare": 1, "cube-compare": 6 } as const;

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

export const createFallbackTextureByKind = (
  device: WebGpuDeviceLike,
  key: string,
): WebGpuTextureLike => {
  if (key === "cube") {
    return createFallbackLayeredGpuTexture(device, SIX);
  }
  if (key === "depth-compare" || key === "cube-compare") {
    return device.createTexture({
      size: { width: ONE, height: ONE, depthOrArrayLayers: FALLBACK_DEPTH_LAYERS[key] },
      format: "depth24plus",
      usage: combineFlags([GPU_TEX_BINDING, GPU_TEX_RENDER_ATTACHMENT]),
    });
  }
  return createFallbackLayeredGpuTexture(device, ONE);
};
