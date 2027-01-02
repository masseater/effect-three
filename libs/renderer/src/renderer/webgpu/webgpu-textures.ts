import {
  CUBE_FACES,
  LAST_OFFSET,
  LONE_ITEM,
  NOTHING,
  QUARTER_SHARE,
  STEP,
  TWICE,
  WHOLE,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { levelLayout, mipLevelCount, texelFormat } from "@effect-three/shading/textures";
import {
  Array as EffArray,
  Number as EffNumber,
  Option,
  Predicate,
  String as EffString,
} from "effect";

import { combineFlags } from "#/renderer/flag-bits.ts";
import type {
  WebGpuDeviceLike,
  WebGpuTextureFormat,
  WebGpuTextureDescriptor,
  WebGpuTextureLike,
} from "#/renderer/scene-input/index.ts";
import {
  DEPTH_FORMATS,
  borrowedTexture,
  canDownsample,
  givenLevelCount,
  hasGivenLevels,
  isFilledByOthers,
  isPictureKind,
  isTextureHandle,
  normalizeTextureInput,
  placedImages,
  resolveGpuTexelFormat,
  sliceSource,
  uploadedSlices,
  whiteSource,
} from "#/renderer/targets/index.ts";
import type { SliceSource, TextureSlice } from "#/renderer/targets/index.ts";
import type {
  TextureDescriptor,
  TextureFormat,
  TextureInput,
  TextureRegionUpload,
} from "#/types.ts";

import { BLIT_FORMATS, generateGpuBlitMipmaps } from "./webgpu-pack.ts";
import {
  GPU_TEX_BINDING,
  GPU_TEX_COPY_DST,
  GPU_TEX_COPY_SRC,
  GPU_TEX_RENDER_ATTACHMENT,
} from "./webgpu-texture-usage.ts";

/** @hime5 effect-three.renderer.webgpu-tex.storage-binding */
const GPU_TEX_STORAGE_BINDING = 8;

/** @hime5 effect-three.renderer.webgpu-tex.created-meta */
export interface CreatedGpuTexture {
  readonly texture: WebGpuTextureLike;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly mipLevelCount: number;
}

/** @hime5 effect-three.renderer.webgpu-tex.source-spec */
interface TextureSourceSpec {
  readonly desc: TextureDescriptor;
  readonly input: TextureInput;
}

/** @hime5 effect-three.renderer.webgpu-tex.upload-spec */
interface TextureUploadSpec extends TextureSourceSpec {
  readonly mipLevelCount: number;
  readonly layers?: ReadonlySet<number>;
}

/** @hime5 effect-three.renderer.webgpu-tex.block-features */
const BLOCK_FEATURES = [
  ["bc", "texture-compression-bc"],
  ["etc2", "texture-compression-etc2"],
  ["eac", "texture-compression-etc2"],
  ["astc", "texture-compression-astc"],
  ["depth32float-stencil8", "depth32float-stencil8"],
  ["pvrtc", "texture-compression-pvrtc"],
] as const;

const supports = (device: WebGpuDeviceLike, feature: string): boolean =>
  Predicate.isNotUndefined(device.hasFeature) && device.hasFeature(feature);

const canHoldFormat = (device: WebGpuDeviceLike, { format }: TextureDescriptor): boolean => {
  for (const [prefix, feature] of BLOCK_FEATURES) {
    if (EffString.startsWith(prefix)(format)) {
      return supports(device, feature);
    }
  }
  return true;
};

const gpuSource = (device: WebGpuDeviceLike, { desc, input }: TextureSourceSpec): SliceSource => {
  const source = sliceSource(desc, input);
  if (canHoldFormat(device, desc)) {
    return source;
  }
  return whiteSource(source);
};

const wantsMipChain = (desc: TextureDescriptor): boolean =>
  desc.mipmaps ||
  desc.kind === "array" ||
  (desc.minFilter !== "linear" && desc.minFilter !== "nearest");

const generatedMipCount = (
  desc: TextureDescriptor,
  input: TextureInput,
  minMips: number,
): number => {
  const maximum = mipLevelCount(desc.width, desc.height);
  if (!canDownsample(desc) || desc.kind === "3d") {
    return WHOLE;
  }
  if (isTextureHandle(input) && input.kind === "cube") {
    return EffNumber.clamp(Math.trunc(input.mipLevelCount), { minimum: 1, maximum });
  }
  if (minMips > WHOLE || wantsMipChain(desc)) {
    return maximum;
  }
  return WHOLE;
};

export const resolveGpuMipCount = (
  desc: TextureDescriptor,
  input: TextureInput,
  minMips = WHOLE,
): number => {
  const source = sliceSource(desc, input);
  if (hasGivenLevels(source)) {
    return givenLevelCount(source);
  }
  if (isFilledByOthers(desc) && !desc.mipmaps) {
    return WHOLE;
  }
  if (desc.kind === "storage" || DEPTH_FORMATS.has(desc.format)) {
    return WHOLE;
  }
  return generatedMipCount(desc, input, minMips);
};

export const textureDepthLayers = (desc: TextureDescriptor): number => {
  if (desc.kind === "cube") {
    return CUBE_FACES;
  }
  if (desc.kind === "array" || desc.kind === "3d") {
    return Math.max(WHOLE, Math.trunc(desc.depth));
  }
  return WHOLE;
};

const isCaptured = (input: TextureInput): boolean =>
  isTextureHandle(input) && input.kind === "cube" && input.isRenderTargetTexture;

const isDrawnInto = (desc: TextureDescriptor, input: TextureInput): boolean =>
  DEPTH_FORMATS.has(desc.format) ||
  isPictureKind(desc) ||
  desc.kind === "framebuffer" ||
  isCaptured(input) ||
  EffArray.isReadonlyArrayNonEmpty(placedImages(input));

const textureUsageFlags = (
  desc: TextureDescriptor,
  input: TextureInput,
  mipCount: number,
): number => {
  const flags: number[] = [GPU_TEX_BINDING, GPU_TEX_COPY_DST];
  const isBlitted =
    desc.mipmaps && mipCount > LONE_ITEM && BLIT_FORMATS.has(resolveGpuTexelFormat(desc));
  if (desc.kind === "storage") {
    flags.push(GPU_TEX_STORAGE_BINDING, GPU_TEX_COPY_SRC);
  }
  if (isBlitted || isDrawnInto(desc, input)) {
    flags.push(GPU_TEX_RENDER_ATTACHMENT);
  }
  return combineFlags(flags);
};

/** @hime5 effect-three.renderer.webgpu-tex.float-image */
interface FloatImage {
  readonly width: number;
  readonly height: number;
  readonly channels: number;
  readonly data: Float32Array;
}

const boxAverage = (
  { width, height, channels, data }: FloatImage,
  at: Readonly<{ x: number; y: number; channel: number }>,
): number => {
  const left = at.x * TWICE;
  const top = at.y * TWICE;
  const right = Math.min(width - LAST_OFFSET, left + STEP);
  const bottom = Math.min(height - LAST_OFFSET, top + STEP);
  const read = (column: number, row: number): number =>
    data[(row * width + column) * channels + at.channel] ?? NOTHING;
  return (
    (read(left, top) + read(right, top) + read(left, bottom) + read(right, bottom)) * QUARTER_SHARE
  );
};

const halveImage = (image: FloatImage): FloatImage => {
  const { channels } = image;
  const width = Math.max(WHOLE, Math.floor(image.width / TWICE));
  const height = Math.max(WHOLE, Math.floor(image.height / TWICE));
  const data = new Float32Array(width * height * channels);
  for (const idx of data.keys()) {
    const texel = Math.floor(idx / channels);
    const y = Math.floor(texel / width);
    data[idx] = boxAverage(image, { x: texel - y * width, y, channel: idx % channels });
  }
  return { width, height, channels, data };
};

const writeSlice = (
  device: WebGpuDeviceLike,
  texture: WebGpuTextureLike,
  { format, slice }: Readonly<{ format: TextureFormat; slice: TextureSlice }>,
): void => {
  const { blockWidth, blockHeight } = texelFormat(format);
  const { width, height, data, level, layer } = slice;
  device.queue.writeTexture(
    { texture, mipLevel: level, origin: [NOTHING, NOTHING, layer] },
    data.buffer,
    { offset: data.byteOffset, ...levelLayout(format, { width, height }) },
    {
      width: Math.ceil(width / blockWidth) * blockWidth,
      height: Math.ceil(height / blockHeight) * blockHeight,
      depthOrArrayLayers: 1,
    },
  );
};

/** @hime5 effect-three.renderer.webgpu-tex.mip-spec */
interface SliceMipSpec {
  readonly desc: TextureDescriptor;
  readonly slice: TextureSlice;
  readonly mipLevelCount: number;
}

const writeFloatMips = (
  device: WebGpuDeviceLike,
  texture: WebGpuTextureLike,
  { desc, slice, mipLevelCount: count }: SliceMipSpec,
): void => {
  if (!(slice.data instanceof Float32Array)) {
    return;
  }
  const { stored: format } = texelFormat(desc.format);
  const { channels } = texelFormat(format);
  let image: FloatImage = { ...slice, data: slice.data, channels };
  for (let level = 1; level < count; level += STEP) {
    image = halveImage(image);
    const { width, height, data } = image;
    writeSlice(device, texture, { format, slice: { ...slice, level, width, height, data } });
  }
};

const writeMips = (
  device: WebGpuDeviceLike,
  texture: WebGpuTextureLike,
  spec: SliceMipSpec,
): void => {
  const format = resolveGpuTexelFormat(spec.desc);
  const { mipLevelCount: count, slice } = spec;
  if (BLIT_FORMATS.has(format)) {
    generateGpuBlitMipmaps(device, texture, {
      format,
      mipLevelCount: count,
      layer: slice.layer,
    });
    return;
  }
  writeFloatMips(device, texture, spec);
};

const isWanted = ({ layers }: TextureUploadSpec, { layer }: TextureSlice): boolean =>
  Predicate.isUndefined(layers) || layers.has(layer);

const uploadSlices = (
  device: WebGpuDeviceLike,
  texture: WebGpuTextureLike,
  spec: TextureUploadSpec,
): void => {
  const source = gpuSource(device, spec);
  const { desc } = source;
  const { stored: format } = texelFormat(desc.format);
  const isGenerated = desc.mipmaps && spec.mipLevelCount > LONE_ITEM && !hasGivenLevels(source);
  for (const slice of uploadedSlices(source)) {
    if (isWanted(spec, slice)) {
      writeSlice(device, texture, { format, slice });
      if (isGenerated) {
        writeMips(device, texture, { desc, slice, mipLevelCount: spec.mipLevelCount });
      }
    }
  }
};

const uploadImages = (
  device: WebGpuDeviceLike,
  texture: WebGpuTextureLike,
  spec: TextureUploadSpec,
): boolean => {
  const images = placedImages(spec.input);
  const copyExt = device.queue.copyExternalImageToTexture;
  if (!EffArray.isReadonlyArrayNonEmpty(images) || Predicate.isUndefined(copyExt)) {
    return false;
  }
  const { flipY, premultiplyAlpha, width, height, mipmaps } = spec.desc;
  for (const { layer, image } of images) {
    copyExt(
      { source: image, flipY },
      { texture, origin: [NOTHING, NOTHING, layer], premultipliedAlpha: premultiplyAlpha },
      { width, height, depthOrArrayLayers: 1 },
    );
    if (spec.mipLevelCount > LONE_ITEM && mipmaps) {
      generateGpuBlitMipmaps(device, texture, {
        format: resolveGpuTexelFormat(spec.desc),
        mipLevelCount: spec.mipLevelCount,
        layer,
      });
    }
  }
  return true;
};

export const uploadGpuTextureData = (
  device: WebGpuDeviceLike,
  tex: WebGpuTextureLike,
  spec: TextureUploadSpec,
): void => {
  const { kind, format } = spec.desc;
  if (isFilledByOthers(spec.desc) || uploadImages(device, tex, spec)) {
    return;
  }
  if (kind === "storage" || DEPTH_FORMATS.has(format)) {
    return;
  }
  uploadSlices(device, tex, spec);
};

const resolveGpuTexDimension = (
  kind: TextureDescriptor["kind"],
): NonNullable<WebGpuTextureDescriptor["dimension"]> => {
  if (kind === "3d") {
    return "3d";
  }
  return "2d";
};

const gpuTextureSize = ({
  desc,
}: SliceSource): Readonly<{ width: number; height: number; depthOrArrayLayers: number }> => {
  const { blockWidth, blockHeight } = texelFormat(desc.format);
  return {
    width: Math.ceil(Math.max(WHOLE, Math.trunc(desc.width)) / blockWidth) * blockWidth,
    height: Math.ceil(Math.max(WHOLE, Math.trunc(desc.height)) / blockHeight) * blockHeight,
    depthOrArrayLayers: textureDepthLayers(desc),
  };
};

const heldMipCount = (source: SliceSource, wanted: number): number =>
  Math.min(wanted, mipLevelCount(source.desc.width, source.desc.height));

/** @hime5 effect-three.renderer.webgpu-tex.wish */
interface GpuTextureWish {
  readonly minMipLevels?: number | undefined;
  readonly format?: WebGpuTextureFormat;
}

export const borrowGpuTexture = (
  device: WebGpuDeviceLike,
  input: TextureInput,
): Option.Option<CreatedGpuTexture> =>
  borrowedTexture(input).pipe(
    Option.flatMap((native) => {
      if (Predicate.isUndefined(device.borrowTexture)) {
        return Option.none();
      }
      return device.borrowTexture(native);
    }),
    Option.map((texture) => {
      const { width, height } = normalizeTextureInput(input);
      return { texture, width, height, depth: WHOLE, mipLevelCount: WHOLE };
    }),
  );

export const createGpuTextureWithMeta = (
  device: WebGpuDeviceLike,
  input: TextureInput,
  { minMipLevels, format }: GpuTextureWish = {},
): CreatedGpuTexture => {
  const desc = normalizeTextureInput(input);
  const count = resolveGpuMipCount(desc, input, minMipLevels);
  const source = gpuSource(device, { desc, input });
  const texture = device.createTexture({
    size: gpuTextureSize(source),
    dimension: resolveGpuTexDimension(desc.kind),
    mipLevelCount: heldMipCount(source, count),
    format: format ?? resolveGpuTexelFormat(source.desc),
    usage: textureUsageFlags(source.desc, input, count),
  });
  uploadGpuTextureData(device, texture, { desc, input, mipLevelCount: count });
  return {
    texture,
    width: Math.max(WHOLE, Math.trunc(desc.width)),
    height: Math.max(WHOLE, Math.trunc(desc.height)),
    depth: textureDepthLayers(desc),
    mipLevelCount: count,
  };
};

export const writeGpuTextureRegion = (
  device: WebGpuDeviceLike,
  texture: WebGpuTextureLike,
  region: TextureRegionUpload,
): void => {
  const origin = region.origin ?? [NOTHING, NOTHING, NOTHING];
  const mipLevel = Math.max(NOTHING, Math.trunc(region.mipLevel ?? NOTHING));
  const layout: { offset?: number; bytesPerRow?: number; rowsPerImage?: number } = {
    offset: region.data.byteOffset + (region.offset ?? NOTHING),
    bytesPerRow: Math.max(WHOLE, Math.trunc(region.bytesPerRow)),
  };
  if (Predicate.isNotUndefined(region.rowsPerImage)) {
    layout.rowsPerImage = Math.max(WHOLE, Math.trunc(region.rowsPerImage));
  }
  device.queue.writeTexture({ texture, mipLevel, origin }, region.data.buffer, layout, {
    width: Math.max(WHOLE, Math.trunc(region.size[X_OFFSET])),
    height: Math.max(WHOLE, Math.trunc(region.size[Y_OFFSET])),
    depthOrArrayLayers: Math.max(WHOLE, Math.trunc(region.size[Z_OFFSET])),
  });
};
