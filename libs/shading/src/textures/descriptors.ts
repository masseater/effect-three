import { NOTHING, WHOLE } from "@effect-three/numbers";
import { freshName } from "@effect-three/tsl/tsl";
import { Option } from "effect";

import type {
  DepthFuncMode,
  RenderTargetDescriptor,
  TextureColorSpace,
  TextureDataArray,
  TextureDescriptor,
  TextureFilterMode,
  TextureFormat,
  TextureKind,
  TextureLevel,
  TextureMapping,
  TextureWrapMode,
} from "#/types.ts";

import { placeUv } from "./uv-matrix.ts";
import type { UvPlacement } from "./uv-matrix.ts";

/** @hime5 effect-three.textures.descriptors.options */
export interface TextureOptions extends Partial<UvPlacement> {
  readonly id?: string;
  readonly width?: number;
  readonly height?: number;
  readonly depth?: number;
  readonly format?: TextureFormat;
  readonly colorSpace?: TextureColorSpace;
  readonly mapping?: TextureMapping;
  readonly wrapS?: TextureWrapMode;
  readonly wrapT?: TextureWrapMode;
  readonly wrapR?: TextureWrapMode;
  readonly minFilter?: TextureFilterMode;
  readonly magFilter?: TextureFilterMode;
  readonly mipmaps?: boolean;
  readonly anisotropy?: number;
  readonly data?: TextureDataArray;
  readonly levels?: readonly TextureLevel[];
  readonly compareFunction?: DepthFuncMode;
  readonly flipY?: boolean;
  readonly premultiplyAlpha?: boolean;
  readonly channel?: number;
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

export const clampPositiveInt = (val: number): number => Math.max(WHOLE, Math.trunc(val));

export const defaultFlipYForKind = (kind: TextureKind): boolean =>
  kind === "2d" || kind === "canvas" || kind === "video";

export const defaultMappingForKind = (kind: TextureKind): TextureMapping => {
  if (kind === "cube") {
    return "cube-reflection";
  }
  return "uv";
};

const textureSizeAndFormat = (
  kind: TextureKind,
  options: TextureOptions,
): Pick<
  TextureDescriptor,
  "id" | "kind" | "width" | "height" | "depth" | "format" | "colorSpace" | "mapping"
> => ({
  id: options.id ?? freshName(`${kind}-texture`),
  kind,
  width: clampPositiveInt(options.width ?? WHOLE),
  height: clampPositiveInt(options.height ?? WHOLE),
  depth: clampPositiveInt(options.depth ?? WHOLE),
  format: options.format ?? "rgba8unorm",
  colorSpace: options.colorSpace ?? "no-color-space",
  mapping: options.mapping ?? defaultMappingForKind(kind),
});

const textureWrapDefaults = (
  options: TextureOptions,
): Pick<TextureDescriptor, "wrapS" | "wrapT" | "wrapR" | "anisotropy"> => ({
  wrapS: options.wrapS ?? "clamp-to-edge",
  wrapT: options.wrapT ?? "clamp-to-edge",
  wrapR: options.wrapR ?? "clamp-to-edge",
  anisotropy: Math.max(WHOLE, options.anisotropy ?? WHOLE),
});

const textureFilterDefaults = (
  options: TextureOptions,
): Pick<TextureDescriptor, "minFilter" | "magFilter" | "mipmaps"> => ({
  minFilter: options.minFilter ?? "linear-mipmap-linear",
  magFilter: options.magFilter ?? "linear",
  mipmaps: options.mipmaps ?? true,
});

const texturePayloadDefaults = (
  kind: TextureKind,
  options: TextureOptions,
): Pick<
  TextureDescriptor,
  "data" | "levels" | "compareFunction" | "flipY" | "premultiplyAlpha"
> => ({
  data: Option.fromUndefinedOr(options.data),
  levels: options.levels ?? [],
  compareFunction: Option.fromUndefinedOr(options.compareFunction),
  flipY: options.flipY ?? defaultFlipYForKind(kind),
  premultiplyAlpha: options.premultiplyAlpha ?? false,
});

const makeTexture = (kind: TextureKind, options: TextureOptions = {}): TextureDescriptor => ({
  ...textureSizeAndFormat(kind, options),
  ...textureWrapDefaults(options),
  ...textureFilterDefaults(options),
  ...texturePayloadDefaults(kind, options),
  channel: options.channel ?? NOTHING,
  uvMatrix: placeUv(options),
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
  makeTexture("cube", { depth: 6, ...options });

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

export const storageTexture = (options: TextureOptions = {}): TextureDescriptor =>
  makeTexture("storage", {
    format: "rgba16float",
    colorSpace: "no-color-space",
    minFilter: "linear",
    magFilter: "linear",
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
  anisotropy: Math.max(WHOLE, patch.anisotropy ?? texture.anisotropy),
});

export const renderTarget = (options: RenderTargetOptions = {}): RenderTargetDescriptor => ({
  id: options.id ?? freshName("render-target"),
  width: Math.max(WHOLE, Math.trunc(options.width ?? WHOLE)),
  height: Math.max(WHOLE, Math.trunc(options.height ?? WHOLE)),
  depth: Math.max(WHOLE, Math.trunc(options.depth ?? WHOLE)),
  samples: Math.max(WHOLE, Math.trunc(options.samples ?? WHOLE)),
  colorCount: Math.max(NOTHING, Math.trunc(options.colorCount ?? WHOLE)),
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
): RenderTargetDescriptor => renderTarget({ id: freshName("msaa-target"), width, height, samples });

export const mrtRenderTarget = (
  width: number,
  height: number,
  colorCount: number,
): RenderTargetDescriptor =>
  renderTarget({ id: freshName("mrt-target"), width, height, colorCount, format: "rgba16float" });

export const cubeRenderTarget = (size: number): RenderTargetDescriptor =>
  renderTarget({ id: freshName("cube-target"), width: size, height: size, depth: 6, isCube: true });

export const arrayRenderTarget = (
  width: number,
  height: number,
  layers: number,
): RenderTargetDescriptor =>
  renderTarget({ id: freshName("array-target"), width, height, depth: layers, isArray: true });

export const data3DRenderTarget = (
  width: number,
  height: number,
  depth: number,
): RenderTargetDescriptor => renderTarget({ id: "3d-target", width, height, depth, is3D: true });
