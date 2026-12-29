import { ONE, SIX, ZERO } from "@effect-three/core/numbers";
import { Option } from "effect";

import type {
  RenderTargetDescriptor,
  TextureColorSpace,
  TextureDescriptor,
  TextureFilterMode,
  TextureFormat,
  TextureKind,
  TextureWrapMode,
} from "#/types.ts";

/** @hime5 effect-three.textures.descriptors.options */
interface TextureOptions {
  readonly id?: string;
  readonly width?: number;
  readonly height?: number;
  readonly depth?: number;
  readonly format?: TextureFormat;
  readonly colorSpace?: TextureColorSpace;
  readonly wrapS?: TextureWrapMode;
  readonly wrapT?: TextureWrapMode;
  readonly wrapR?: TextureWrapMode;
  readonly minFilter?: TextureFilterMode;
  readonly magFilter?: TextureFilterMode;
  readonly mipmaps?: boolean;
  readonly anisotropy?: number;
  readonly data?: Float32Array;
}

/** @hime5 effect-three.textures.descriptors.target-options */
interface RenderTargetOptions {
  readonly id?: string;
  readonly width?: number;
  readonly height?: number;
  readonly depth?: number;
  readonly samples?: number;
  readonly colorCount?: number;
  readonly format?: TextureFormat;
  readonly hasDepth?: boolean;
  readonly isCube?: boolean;
  readonly isArray?: boolean;
  readonly is3D?: boolean;
}

const clampPositiveInt = (val: number): number => Math.max(ONE, Math.trunc(val));

const textureSizeAndFormat = (
  kind: TextureKind,
  options: TextureOptions,
): Pick<
  TextureDescriptor,
  "id" | "kind" | "width" | "height" | "depth" | "format" | "colorSpace"
> => ({
  id: options.id ?? `${kind}-texture`,
  kind,
  width: clampPositiveInt(options.width ?? ONE),
  height: clampPositiveInt(options.height ?? ONE),
  depth: clampPositiveInt(options.depth ?? ONE),
  format: options.format ?? "rgba8unorm",
  colorSpace: options.colorSpace ?? "no-color-space",
});

const textureSamplingDefaults = (
  options: TextureOptions,
): Pick<
  TextureDescriptor,
  "wrapS" | "wrapT" | "wrapR" | "minFilter" | "magFilter" | "mipmaps" | "anisotropy" | "data"
> => ({
  wrapS: options.wrapS ?? "clamp-to-edge",
  wrapT: options.wrapT ?? "clamp-to-edge",
  wrapR: options.wrapR ?? "clamp-to-edge",
  minFilter: options.minFilter ?? "linear-mipmap-linear",
  magFilter: options.magFilter ?? "linear",
  mipmaps: options.mipmaps ?? true,
  anisotropy: Math.max(ONE, options.anisotropy ?? ONE),
  data: Option.fromUndefinedOr(options.data),
});

const makeTexture = (kind: TextureKind, options: TextureOptions = {}): TextureDescriptor => ({
  ...textureSizeAndFormat(kind, options),
  ...textureSamplingDefaults(options),
});

export const texture2D = (options: TextureOptions = {}): TextureDescriptor =>
  makeTexture("2d", options);

export const dataTexture = (options: TextureOptions = {}): TextureDescriptor =>
  makeTexture("data", {
    minFilter: "nearest",
    magFilter: "nearest",
    mipmaps: false,
    ...options,
  });

export const compressedTexture = (options: TextureOptions = {}): TextureDescriptor =>
  makeTexture("compressed", { format: "bc7-rgba-unorm", ...options });

export const cubeTexture = (options: TextureOptions = {}): TextureDescriptor =>
  makeTexture("cube", { depth: SIX, ...options });

export const data3DTexture = (options: TextureOptions = {}): TextureDescriptor =>
  makeTexture("3d", { mipmaps: false, ...options });

export const dataArrayTexture = (options: TextureOptions = {}): TextureDescriptor =>
  makeTexture("array", { mipmaps: false, ...options });

export const canvasTexture = (options: TextureOptions = {}): TextureDescriptor =>
  makeTexture("canvas", options);

export const videoTexture = (options: TextureOptions = {}): TextureDescriptor =>
  makeTexture("video", { mipmaps: false, ...options });

export const depthTexture = (options: TextureOptions = {}): TextureDescriptor =>
  makeTexture("depth", {
    format: "depth24plus",
    colorSpace: "no-color-space",
    minFilter: "nearest",
    magFilter: "nearest",
    mipmaps: false,
    ...options,
  });

export const withSamplerOptions = (
  texture: TextureDescriptor,
  patch: Pick<
    Partial<TextureDescriptor>,
    "wrapS" | "wrapT" | "wrapR" | "minFilter" | "magFilter" | "mipmaps" | "anisotropy"
  >,
): TextureDescriptor => ({
  ...texture,
  wrapS: patch.wrapS ?? texture.wrapS,
  wrapT: patch.wrapT ?? texture.wrapT,
  wrapR: patch.wrapR ?? texture.wrapR,
  minFilter: patch.minFilter ?? texture.minFilter,
  magFilter: patch.magFilter ?? texture.magFilter,
  mipmaps: patch.mipmaps ?? texture.mipmaps,
  anisotropy: Math.max(ONE, patch.anisotropy ?? texture.anisotropy),
});

export const renderTarget = (options: RenderTargetOptions = {}): RenderTargetDescriptor => ({
  id: options.id ?? "render-target",
  width: Math.max(ONE, Math.trunc(options.width ?? ONE)),
  height: Math.max(ONE, Math.trunc(options.height ?? ONE)),
  depth: Math.max(ONE, Math.trunc(options.depth ?? ONE)),
  samples: Math.max(ONE, Math.trunc(options.samples ?? ONE)),
  colorCount: Math.max(ZERO, Math.trunc(options.colorCount ?? ONE)),
  format: options.format ?? "rgba8unorm",
  hasDepth: options.hasDepth ?? true,
  isCube: options.isCube ?? false,
  isArray: options.isArray ?? false,
  is3D: options.is3D ?? false,
});

export const msaaRenderTarget = (
  width: number,
  height: number,
  samples: number,
): RenderTargetDescriptor => renderTarget({ id: "msaa-target", width, height, samples });

export const mrtRenderTarget = (
  width: number,
  height: number,
  colorCount: number,
): RenderTargetDescriptor =>
  renderTarget({ id: "mrt-target", width, height, colorCount, format: "rgba16float" });

export const cubeRenderTarget = (size: number): RenderTargetDescriptor =>
  renderTarget({ id: "cube-target", width: size, height: size, depth: SIX, isCube: true });

export const arrayRenderTarget = (
  width: number,
  height: number,
  layers: number,
): RenderTargetDescriptor =>
  renderTarget({ id: "array-target", width, height, depth: layers, isArray: true });

export const data3DRenderTarget = (
  width: number,
  height: number,
  depth: number,
): RenderTargetDescriptor => renderTarget({ id: "3d-target", width, height, depth, is3D: true });
