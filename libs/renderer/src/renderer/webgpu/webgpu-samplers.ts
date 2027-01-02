import { BYTE_MAX, CUBE_FACES, NOTHING, STEP, WHOLE } from "@effect-three/numbers";
import { Option } from "effect";

import { combineFlags } from "#/renderer/flag-bits.ts";
import type {
  WebGpuAddressMode,
  WebGpuDeviceLike,
  WebGpuFilterMode,
  WebGpuSamplerDescriptor,
  WebGpuTextureDescriptor,
  WebGpuTextureLike,
} from "#/renderer/scene-input/index.ts";
import { DEPTH_FORMATS, resolveGpuFilterParts } from "#/renderer/targets/index.ts";
import type { TextureDescriptor } from "#/types.ts";

import {
  GPU_TEX_BINDING,
  GPU_TEX_COPY_DST,
  GPU_TEX_RENDER_ATTACHMENT,
} from "./webgpu-texture-usage.ts";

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
  if (DEPTH_FORMATS.has(desc.format) && Option.isNone(desc.compareFunction)) {
    return {
      minFilter: "nearest",
      magFilter: "nearest",
      mipmapFilter: "nearest",
      maxAnisotropy: 1,
    };
  }
  const minParts = resolveGpuFilterParts(desc.minFilter);
  const magParts = resolveGpuFilterParts(desc.magFilter);
  let maxAnisotropy = 1;
  if (
    minParts.filter === "linear" &&
    magParts.filter === "linear" &&
    minParts.mipmap === "linear"
  ) {
    maxAnisotropy = Math.max(WHOLE, Math.trunc(desc.anisotropy));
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
      compare: desc.compareFunction.value,
    });
  }
  return device.createSampler(base);
};

const createFallbackLayeredGpuTexture = (
  device: WebGpuDeviceLike,
  layers: number,
  dimension: NonNullable<WebGpuTextureDescriptor["dimension"]> = "2d",
): WebGpuTextureLike => {
  const texture = device.createTexture({
    size: { width: 1, height: 1, depthOrArrayLayers: layers },
    dimension,
    format: "rgba8unorm",
    usage: combineFlags([GPU_TEX_BINDING, GPU_TEX_COPY_DST]),
  });
  for (let layer = 0; layer < layers; layer += STEP) {
    device.queue.writeTexture(
      { texture, origin: [NOTHING, NOTHING, layer] },
      FALLBACK_WHITE_RGBA.buffer,
      { bytesPerRow: 4, rowsPerImage: 1 },
      { width: 1, height: 1, depthOrArrayLayers: 1 },
    );
  }
  return texture;
};

export const createFallbackTextureByKind = (
  device: WebGpuDeviceLike,
  key: string,
): WebGpuTextureLike => {
  if (key === "cube") {
    return createFallbackLayeredGpuTexture(device, CUBE_FACES);
  }
  if (key === "depth-compare" || key === "cube-compare") {
    return device.createTexture({
      size: { width: 1, height: 1, depthOrArrayLayers: FALLBACK_DEPTH_LAYERS[key] },
      format: "depth24plus",
      usage: combineFlags([GPU_TEX_BINDING, GPU_TEX_RENDER_ATTACHMENT]),
    });
  }
  if (key === "3d") {
    return createFallbackLayeredGpuTexture(device, WHOLE, key);
  }
  return createFallbackLayeredGpuTexture(device, WHOLE);
};
