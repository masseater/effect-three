import { BYTE_MAX, FOUR, ONE, QUARTER, SIX, TWO, ZERO } from "@effect-three/core/numbers";
import { toHalfFloat } from "@effect-three/shading/textures";
import { Array as EffArray, Number as EffNumber, Option, Predicate } from "effect";

import type {
  TextureDataArray,
  TextureDescriptor,
  TextureFormat,
  TextureInput,
  TextureRegionUpload,
} from "#/types.ts";

import { combineFlags } from "./scene-types.ts";
import type { WebGpuDeviceLike, WebGpuTextureLike } from "./scene-types.ts";
import { isTextureHandle, normalizeTextureInput } from "./targets.ts";
import {
  bytesPerPixelForFormat,
  isDepthTextureFormat,
  isFloatTextureFormat,
  resolveGpuTexelFormat,
  textureDataToRgbaBytes,
} from "./texture-formats.ts";
import {
  GPU_TEX_BINDING,
  GPU_TEX_COPY_DST,
  GPU_TEX_COPY_SRC,
  GPU_TEX_RENDER_ATTACHMENT,
  canGpuBlitMipmaps,
  generateGpuBlitMipmaps,
} from "./webgpu-pack.ts";

/** @hime5 effect-three.renderer.webgpu-tex.storage-binding */
const GPU_TEX_STORAGE_BINDING = 8;

/** @hime5 effect-three.renderer.webgpu-tex.white-rgba */
const WHITE_RGBA = new Uint8Array([BYTE_MAX, BYTE_MAX, BYTE_MAX, BYTE_MAX]);

/** @hime5 effect-three.renderer.webgpu-tex.created-meta */
export interface CreatedGpuTexture {
  readonly texture: WebGpuTextureLike;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly mipLevelCount: number;
}

/** @hime5 effect-three.renderer.webgpu-tex.cube-probe */
interface CubeHandleProbe {
  readonly kind: "cube";
  readonly faces: readonly (TextureDataArray | undefined)[];
  readonly mipLevelCount: number;
}

/** @hime5 effect-three.renderer.webgpu-tex.upload-spec */
export interface TextureUploadSpec {
  readonly desc: TextureDescriptor;
  readonly input: TextureInput;
  readonly width: number;
  readonly height: number;
  readonly depthOrArrayLayers: number;
  readonly mipLevelCount: number;
}

const isCubeTextureHandle = (input: TextureInput): input is TextureInput & CubeHandleProbe =>
  isTextureHandle(input) &&
  input.kind === "cube" &&
  "faces" in input &&
  EffArray.isArray(input.faces);

const isDataReady = (input: TextureInput): boolean => {
  if (isTextureHandle(input) && "dataReady" in input && Predicate.isBoolean(input.dataReady)) {
    return input.dataReady;
  }
  return true;
};

const readCanvasSource = (input: TextureInput): unknown => {
  if (isTextureHandle(input) && "source" in input) {
    return input.source;
  }
  return Option.getOrUndefined(Option.none());
};

const computeMipLevelCount = (width: number, height: number): number =>
  Math.floor(Math.log2(Math.max(ONE, width, height))) + ONE;

const isCompressedFormat = (format: TextureFormat): boolean =>
  format === "bc7-rgba-unorm" || format === "astc-4x4-unorm";

const wantsMipChain = (desc: TextureDescriptor, minMips?: number): boolean =>
  desc.mipmaps ||
  desc.kind === "array" ||
  (desc.minFilter !== "linear" && desc.minFilter !== "nearest") ||
  (Predicate.isNotUndefined(minMips) && minMips > ONE);

export const resolveGpuMipCount = (
  desc: TextureDescriptor,
  input: TextureInput,
  minMips?: number,
): number => {
  const maxMips = computeMipLevelCount(desc.width, desc.height);
  if (maxMips <= ONE || desc.kind === "storage" || isDepthTextureFormat(desc.format)) {
    return ONE;
  }
  if (isCompressedFormat(desc.format)) {
    return ONE;
  }
  if (isCubeTextureHandle(input)) {
    return EffNumber.clamp(Math.trunc(input.mipLevelCount), { minimum: ONE, maximum: maxMips });
  }
  if (wantsMipChain(desc, minMips)) {
    return maxMips;
  }
  return ONE;
};

export const textureDepthLayers = (desc: TextureDescriptor): number => {
  if (desc.kind === "cube") {
    return SIX;
  }
  if (desc.kind === "array" || desc.kind === "3d") {
    return Math.max(ONE, Math.trunc(desc.depth));
  }
  return ONE;
};

const isCaptured = (input: TextureInput): boolean =>
  isTextureHandle(input) && input.kind === "cube" && input.isRenderTargetTexture;

const textureUsageFlags = (
  desc: TextureDescriptor,
  input: TextureInput,
  mipCount: number,
): number => {
  const flags: number[] = [GPU_TEX_BINDING, GPU_TEX_COPY_DST];
  if (desc.kind === "storage") {
    flags.push(GPU_TEX_STORAGE_BINDING, GPU_TEX_COPY_SRC);
  }
  if (isDepthTextureFormat(desc.format) || desc.kind === "canvas" || isCaptured(input)) {
    flags.push(GPU_TEX_RENDER_ATTACHMENT);
  } else if (desc.mipmaps && mipCount > ONE && canGpuBlitMipmaps(desc.format)) {
    flags.push(GPU_TEX_RENDER_ATTACHMENT);
  }
  return combineFlags(flags);
};

const formatChannels = (format: TextureFormat): number => {
  if (format === "r8unorm") {
    return ONE;
  }
  if (format === "rg8unorm" || format === "rg32float" || format === "rg16float") {
    return TWO;
  }
  return FOUR;
};

const packHalfTexels = (raw: TextureDataArray, format: TextureFormat): TextureDataArray => {
  if (raw instanceof Float32Array && (format === "rgba16float" || format === "rg16float")) {
    return Uint16Array.from(raw, toHalfFloat);
  }
  return raw;
};

const resolveRawPayload = (
  raw: TextureDataArray,
  format: TextureFormat,
  width: number,
): Readonly<{ view: Uint8Array | Float32Array | Uint16Array; bytesPerRow: number }> => {
  if (isFloatTextureFormat(format) || format === "rg8unorm" || format === "r8unorm") {
    return {
      view: packHalfTexels(raw, format),
      bytesPerRow: width * bytesPerPixelForFormat(format),
    };
  }
  const bytes = textureDataToRgbaBytes(raw);
  return { view: bytes, bytesPerRow: width * FOUR };
};

const readSampleVal = (src: ArrayLike<number>, idx: number): number => src[idx] ?? ZERO;

const boxSampleAvg = (
  src: ArrayLike<number>,
  dims: Readonly<{ width: number; height: number; channels: number }>,
  pos: Readonly<{ x: number; y: number; ch: number }>,
): number => {
  const sx0 = pos.x * TWO;
  const sy0 = pos.y * TWO;
  const sx1 = Math.min(dims.width - ONE, sx0 + ONE);
  const sy1 = Math.min(dims.height - ONE, sy0 + ONE);
  const row = dims.width * dims.channels;
  return (
    (readSampleVal(src, sy0 * row + sx0 * dims.channels + pos.ch) +
      readSampleVal(src, sy0 * row + sx1 * dims.channels + pos.ch) +
      readSampleVal(src, sy1 * row + sx0 * dims.channels + pos.ch) +
      readSampleVal(src, sy1 * row + sx1 * dims.channels + pos.ch)) *
    QUARTER
  );
};

const writeDownsampledPixel = (
  src: ArrayLike<number>,
  dst: Uint8Array | Float32Array,
  spec: Readonly<{
    srcW: number;
    srcH: number;
    dstW: number;
    channels: number;
    x: number;
    y: number;
    round: boolean;
  }>,
): void => {
  for (let ch = ZERO; ch < spec.channels; ch += ONE) {
    const avg = boxSampleAvg(
      src,
      { width: spec.srcW, height: spec.srcH, channels: spec.channels },
      { x: spec.x, y: spec.y, ch },
    );
    let val = avg;
    if (spec.round) {
      val = Math.round(avg);
    }
    dst[(spec.y * spec.dstW + spec.x) * spec.channels + ch] = val;
  }
};

const downsampleSlice = (
  src: Uint8Array | Float32Array,
  dims: Readonly<{ width: number; height: number; channels: number }>,
): Readonly<{ view: Uint8Array | Float32Array; width: number; height: number }> => {
  const dstW = Math.max(ONE, Math.floor(dims.width / TWO));
  const dstH = Math.max(ONE, Math.floor(dims.height / TWO));
  const round = src instanceof Uint8Array;
  let dst: Uint8Array | Float32Array = new Float32Array(dstW * dstH * dims.channels);
  if (round) {
    dst = new Uint8Array(dstW * dstH * dims.channels);
  }
  for (let y = ZERO; y < dstH; y += ONE) {
    for (let x = ZERO; x < dstW; x += ONE) {
      writeDownsampledPixel(src, dst, {
        srcW: dims.width,
        srcH: dims.height,
        dstW,
        channels: dims.channels,
        x,
        y,
        round,
      });
    }
  }
  return { view: dst, width: dstW, height: dstH };
};

const uploadCpuMipChainForLayer = (
  device: WebGpuDeviceLike,
  tex: WebGpuTextureLike,
  spec: Readonly<{
    initial: Uint8Array | Float32Array;
    width: number;
    height: number;
    format: TextureFormat;
    mipLevelCount: number;
    layer: number;
  }>,
): void => {
  const channels = formatChannels(spec.format);
  const bpp = bytesPerPixelForFormat(spec.format);
  let cur: Readonly<{ view: Uint8Array | Float32Array; width: number; height: number }> = {
    view: spec.initial,
    width: spec.width,
    height: spec.height,
  };
  for (let mip = ONE; mip < spec.mipLevelCount; mip += ONE) {
    cur = downsampleSlice(cur.view, { width: cur.width, height: cur.height, channels });
    device.queue.writeTexture(
      { texture: tex, mipLevel: mip, origin: [ZERO, ZERO, spec.layer] },
      cur.view.buffer,
      { offset: cur.view.byteOffset, bytesPerRow: cur.width * bpp, rowsPerImage: cur.height },
      { width: cur.width, height: cur.height, depthOrArrayLayers: ONE },
    );
  }
};

/** @hime5 effect-three.renderer.webgpu-tex.slice-spec */
interface TextureSliceSpec {
  readonly raw: TextureDataArray;
  readonly desc: TextureDescriptor;
  readonly width: number;
  readonly height: number;
  readonly mipLevelCount: number;
  readonly layer: number;
}

const writeSliceMips = (
  device: WebGpuDeviceLike,
  tex: WebGpuTextureLike,
  spec: TextureSliceSpec & Readonly<{ view: ReturnType<typeof resolveRawPayload>["view"] }>,
): void => {
  const { view, desc, width, height, mipLevelCount, layer } = spec;
  const isReadable = view instanceof Uint8Array || view instanceof Float32Array;
  if (isReadable && !canGpuBlitMipmaps(resolveGpuTexelFormat(desc))) {
    const { format } = desc;
    const source = { initial: view, width, height, format, mipLevelCount, layer };
    uploadCpuMipChainForLayer(device, tex, source);
    return;
  }
  generateGpuBlitMipmaps(device, tex, {
    format: resolveGpuTexelFormat(desc),
    mipLevelCount,
    layer,
  });
};

const uploadSliceAndMips = (
  device: WebGpuDeviceLike,
  tex: WebGpuTextureLike,
  spec: TextureSliceSpec,
): void => {
  const payload = resolveRawPayload(spec.raw, spec.desc.format, spec.width);
  device.queue.writeTexture(
    { texture: tex, mipLevel: ZERO, origin: [ZERO, ZERO, spec.layer] },
    payload.view.buffer,
    {
      offset: payload.view.byteOffset,
      bytesPerRow: payload.bytesPerRow,
      rowsPerImage: spec.height,
    },
    { width: spec.width, height: spec.height, depthOrArrayLayers: ONE },
  );
  if (spec.mipLevelCount > ONE && spec.desc.mipmaps) {
    writeSliceMips(device, tex, { ...spec, view: payload.view });
  }
};

const sliceLayerView = (
  view: Uint8Array | Float32Array | Uint16Array,
  layerIdx: number,
  elemsPerLayer: number,
): Option.Option<Uint8Array | Float32Array | Uint16Array> => {
  const start = layerIdx * elemsPerLayer;
  if (start + elemsPerLayer > view.length) {
    return Option.none();
  }
  return Option.some(view.subarray(start, start + elemsPerLayer));
};

export const uploadGpuTextureLayers = (
  device: WebGpuDeviceLike,
  tex: WebGpuTextureLike,
  spec: Readonly<{
    desc: TextureDescriptor;
    width: number;
    height: number;
    depth: number;
    mipLevelCount: number;
    layers: Iterable<number>;
  }>,
): void => {
  if (Option.isNone(spec.desc.data)) {
    return;
  }
  const payload = resolveRawPayload(spec.desc.data.value, spec.desc.format, spec.width);
  const elemsPerLayer = spec.width * spec.height * formatChannels(spec.desc.format);
  for (const layer of spec.layers) {
    if (layer >= ZERO && layer < spec.depth) {
      const subOpt = sliceLayerView(payload.view, layer, elemsPerLayer);
      if (Option.isSome(subOpt)) {
        uploadSliceAndMips(device, tex, { ...spec, raw: subOpt.value, layer });
      }
    }
  }
};

const uploadRawSlices = (
  device: WebGpuDeviceLike,
  tex: WebGpuTextureLike,
  spec: TextureUploadSpec,
): void => {
  if (Option.isNone(spec.desc.data)) {
    if (spec.width === ONE && spec.height === ONE && spec.depthOrArrayLayers === ONE) {
      device.queue.writeTexture(
        { texture: tex },
        WHITE_RGBA.buffer,
        { bytesPerRow: FOUR, rowsPerImage: ONE },
        { width: ONE, height: ONE, depthOrArrayLayers: ONE },
      );
    }
    return;
  }
  const indices: number[] = [];
  for (let layer = ZERO; layer < spec.depthOrArrayLayers; layer += ONE) {
    indices.push(layer);
  }
  uploadGpuTextureLayers(device, tex, {
    desc: spec.desc,
    width: spec.width,
    height: spec.height,
    depth: spec.depthOrArrayLayers,
    mipLevelCount: spec.mipLevelCount,
    layers: indices,
  });
};

const uploadCanvasGpuTex = (
  device: WebGpuDeviceLike,
  tex: WebGpuTextureLike,
  spec: TextureUploadSpec,
): boolean => {
  const src = readCanvasSource(spec.input);
  const copyExt = device.queue.copyExternalImageToTexture;
  if (spec.desc.kind !== "canvas" || Predicate.isUndefined(src) || Predicate.isUndefined(copyExt)) {
    return false;
  }
  copyExt(
    { source: src, flipY: spec.desc.flipY },
    { texture: tex, premultipliedAlpha: spec.desc.premultiplyAlpha },
    { width: spec.width, height: spec.height, depthOrArrayLayers: ONE },
  );
  if (spec.mipLevelCount > ONE && spec.desc.mipmaps) {
    generateGpuBlitMipmaps(device, tex, {
      format: resolveGpuTexelFormat(spec.desc),
      mipLevelCount: spec.mipLevelCount,
      layer: ZERO,
    });
  }
  return true;
};

const uploadCubeFaces = (
  device: WebGpuDeviceLike,
  tex: WebGpuTextureLike,
  spec: TextureUploadSpec & Readonly<{ faces: readonly (TextureDataArray | undefined)[] }>,
): void => {
  for (let faceIdx = ZERO; faceIdx < SIX; faceIdx += ONE) {
    const faceData = spec.faces[faceIdx];
    if (Predicate.isNotUndefined(faceData)) {
      uploadSliceAndMips(device, tex, { ...spec, raw: faceData, layer: faceIdx });
    }
  }
};

export const uploadGpuTextureData = (
  device: WebGpuDeviceLike,
  tex: WebGpuTextureLike,
  spec: TextureUploadSpec,
): void => {
  if (uploadCanvasGpuTex(device, tex, spec)) {
    return;
  }
  if (isCubeTextureHandle(spec.input)) {
    uploadCubeFaces(device, tex, { ...spec, faces: spec.input.faces });
    return;
  }
  if (
    !isDataReady(spec.input) ||
    spec.desc.kind === "storage" ||
    isDepthTextureFormat(spec.desc.format)
  ) {
    return;
  }
  uploadRawSlices(device, tex, spec);
};

const resolveGpuTexDimension = (kind: TextureDescriptor["kind"]): "2d" | "3d" => {
  if (kind === "3d") {
    return "3d";
  }
  return "2d";
};

export const createGpuTextureWithMeta = (
  device: WebGpuDeviceLike,
  input: TextureInput,
  minMipLevels?: number,
): CreatedGpuTexture => {
  const desc = normalizeTextureInput(input);
  const width = Math.max(ONE, Math.trunc(desc.width));
  const height = Math.max(ONE, Math.trunc(desc.height));
  const depthOrArrayLayers = textureDepthLayers(desc);
  const mipLevelCount = resolveGpuMipCount(desc, input, minMipLevels);
  const texture = device.createTexture({
    size: { width, height, depthOrArrayLayers },
    dimension: resolveGpuTexDimension(desc.kind),
    mipLevelCount,
    format: resolveGpuTexelFormat(desc),
    usage: textureUsageFlags(desc, input, mipLevelCount),
  });
  uploadGpuTextureData(device, texture, {
    desc,
    input,
    width,
    height,
    depthOrArrayLayers,
    mipLevelCount,
  });
  return { texture, width, height, depth: depthOrArrayLayers, mipLevelCount };
};

export const writeGpuTextureRegion = (
  device: WebGpuDeviceLike,
  texture: WebGpuTextureLike,
  region: TextureRegionUpload,
): void => {
  const origin = region.origin ?? [ZERO, ZERO, ZERO];
  const mipLevel = Math.max(ZERO, Math.trunc(region.mipLevel ?? ZERO));
  const layout: { offset?: number; bytesPerRow?: number; rowsPerImage?: number } = {
    offset: region.data.byteOffset + (region.offset ?? ZERO),
    bytesPerRow: Math.max(ONE, Math.trunc(region.bytesPerRow)),
  };
  if (Predicate.isNotUndefined(region.rowsPerImage)) {
    layout.rowsPerImage = Math.max(ONE, Math.trunc(region.rowsPerImage));
  }
  device.queue.writeTexture({ texture, mipLevel, origin }, region.data.buffer, layout, {
    width: Math.max(ONE, Math.trunc(region.size[ZERO])),
    height: Math.max(ONE, Math.trunc(region.size[ONE])),
    depthOrArrayLayers: Math.max(ONE, Math.trunc(region.size[TWO])),
  });
};
