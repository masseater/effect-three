import { NOTHING, VEC4_SIZE } from "@effect-three/numbers";
import { texelFormat } from "@effect-three/shading/textures";
import {
  Array as EffArray,
  Option,
  Predicate,
  Record as EffRecord,
  String as EffString,
} from "effect";

import type {
  SrgbTextureFormat,
  WebGpuBlendFactor,
  WebGpuFilterMode,
  WebGpuTextureFormat,
} from "#/renderer/scene-input/index.ts";
import type {
  BlendEquationMode,
  BlendFactorMode,
  DepthFuncMode,
  TextureDataArray,
  TextureDescriptor,
  TextureFilterMode,
  TextureFormat,
  TextureKind,
  TextureWrapMode,
} from "#/types.ts";

const isFloat32 = (stored: string): boolean => EffString.endsWith("32float")(stored);

export const canDownsample = ({ format }: Pick<TextureDescriptor, "format">): boolean => {
  const { stored, sampling, isBlock } = texelFormat(format);
  if (sampling !== "float" || isBlock) {
    return false;
  }
  return !EffString.endsWith("snorm")(stored) && !EffString.endsWith("ufloat")(stored);
};

export const bytesPerPixelForFormat = (format: TextureFormat): number =>
  texelFormat(format).blockBytes;

/** @hime5 effect-three.renderer.texture-formats.depth-formats */
const DEPTH_FORMAT_NAMES = {
  half: "depth16unorm",
  screen: "depth24plus",
  screenStencil: "depth24plus-stencil8",
  float: "depth32float",
  floatStencil: "depth32float-stencil8",
} as const;

export const DEPTH_FORMATS: ReadonlySet<string> = new Set(EffRecord.values(DEPTH_FORMAT_NAMES));

export const screenDepthFormat = (
  hasStencil = false,
): (typeof DEPTH_FORMAT_NAMES)["screen" | "screenStencil"] => {
  if (hasStencil) {
    return DEPTH_FORMAT_NAMES.screenStencil;
  }
  return DEPTH_FORMAT_NAMES.screen;
};

export const isFloatTextureFormat = (format: TextureFormat): boolean => texelFormat(format).isFloat;

export type TexelLayout = Pick<TextureDescriptor, "format" | "colorSpace" | "kind">;

export const isSrgbTexture = ({ format, colorSpace, kind }: TexelLayout): boolean =>
  texelFormat(format).hasSrgb && colorSpace === "srgb" && kind !== "storage";

type UnheldFormat = Exclude<TextureFormat, GPUTextureFormat>;

/** @hime5 effect-three.renderer.texture-formats.gpu-substitutes */
const GPU_SUBSTITUTES = new Map<string, "bc1-rgba-unorm">([["bc1-rgb-unorm", "bc1-rgba-unorm"]]);

const isUnheld = (format: TextureFormat): format is UnheldFormat =>
  format === "bc1-rgb-unorm" ||
  EffString.startsWith("pvrtc")(format) ||
  texelFormat(format).stored !== format;

const heldFormat = (format: TextureFormat): Extract<TextureFormat, GPUTextureFormat> => {
  if (isUnheld(format)) {
    return GPU_SUBSTITUTES.get(format) ?? "rgba8unorm";
  }
  return format;
};

export const resolveGpuTextureFormat = (
  format: TextureFormat,
): Extract<TextureFormat, GPUTextureFormat> => heldFormat(texelFormat(format).stored);

const isSrgbName = (name: string): name is SrgbTextureFormat => EffString.endsWith("-srgb")(name);

export const resolveGpuTexelFormat = (layout: TexelLayout): WebGpuTextureFormat => {
  const format = resolveGpuTextureFormat(layout.format);
  const srgbName = EffArray.join([format, "srgb"], "-");
  if (isSrgbTexture(layout) && isSrgbName(srgbName)) {
    return srgbName;
  }
  return format;
};

export const resolveGlTextureTarget = (gl: WebGL2RenderingContext, kind: TextureKind): number => {
  if (kind === "array") {
    return gl.TEXTURE_2D_ARRAY;
  }
  if (kind === "cube") {
    return gl.TEXTURE_CUBE_MAP;
  }
  if (kind === "3d") {
    return gl.TEXTURE_3D;
  }
  return gl.TEXTURE_2D;
};

export const resolveGlFilterMode = (
  gl: WebGL2RenderingContext,
  mode: TextureFilterMode,
): number => {
  const table: Readonly<Record<TextureFilterMode, number>> = {
    nearest: gl.NEAREST,
    "nearest-mipmap-nearest": gl.NEAREST_MIPMAP_NEAREST,
    "nearest-mipmap-linear": gl.NEAREST_MIPMAP_LINEAR,
    linear: gl.LINEAR,
    "linear-mipmap-nearest": gl.LINEAR_MIPMAP_NEAREST,
    "linear-mipmap-linear": gl.LINEAR_MIPMAP_LINEAR,
  };
  return table[mode];
};

/** @hime5 effect-three.renderer.texture-formats.gpu-filters */
const GPU_FILTERS: Readonly<
  Record<TextureFilterMode, Readonly<{ filter: WebGpuFilterMode; mipmap: WebGpuFilterMode }>>
> = {
  nearest: { filter: "nearest", mipmap: "nearest" },
  "nearest-mipmap-nearest": { filter: "nearest", mipmap: "nearest" },
  "nearest-mipmap-linear": { filter: "nearest", mipmap: "linear" },
  linear: { filter: "linear", mipmap: "nearest" },
  "linear-mipmap-nearest": { filter: "linear", mipmap: "nearest" },
  "linear-mipmap-linear": { filter: "linear", mipmap: "linear" },
};

export const resolveGpuFilterParts = (
  mode: TextureFilterMode,
): (typeof GPU_FILTERS)[TextureFilterMode] => GPU_FILTERS[mode];

export const resolveGlDepthFunc = (gl: WebGL2RenderingContext, mode: DepthFuncMode): number => {
  const table: Readonly<Record<DepthFuncMode, number>> = {
    never: gl.NEVER,
    always: gl.ALWAYS,
    less: gl.LESS,
    "less-equal": gl.LEQUAL,
    equal: gl.EQUAL,
    "greater-equal": gl.GEQUAL,
    greater: gl.GREATER,
    "not-equal": gl.NOTEQUAL,
  };
  return table[mode];
};

export const resolveGlBlendEquation = (
  gl: WebGL2RenderingContext,
  eq: BlendEquationMode,
): number => {
  const table: Readonly<Record<BlendEquationMode, number>> = {
    add: gl.FUNC_ADD,
    subtract: gl.FUNC_SUBTRACT,
    "reverse-subtract": gl.FUNC_REVERSE_SUBTRACT,
    min: gl.MIN,
    max: gl.MAX,
  };
  return table[eq];
};

export const resolveGlBlendFactor = (
  gl: WebGL2RenderingContext,
  factor: BlendFactorMode,
): number => {
  const table: Readonly<Record<BlendFactorMode, number>> = {
    zero: gl.ZERO,
    one: gl.ONE,
    "src-color": gl.SRC_COLOR,
    "one-minus-src-color": gl.ONE_MINUS_SRC_COLOR,
    "src-alpha": gl.SRC_ALPHA,
    "one-minus-src-alpha": gl.ONE_MINUS_SRC_ALPHA,
    "dst-alpha": gl.DST_ALPHA,
    "one-minus-dst-alpha": gl.ONE_MINUS_DST_ALPHA,
    "dst-color": gl.DST_COLOR,
    "one-minus-dst-color": gl.ONE_MINUS_DST_COLOR,
    "src-alpha-saturate": gl.SRC_ALPHA_SATURATE,
    "constant-color": gl.CONSTANT_COLOR,
    "one-minus-constant-color": gl.ONE_MINUS_CONSTANT_COLOR,
    "constant-alpha": gl.CONSTANT_ALPHA,
    "one-minus-constant-alpha": gl.ONE_MINUS_CONSTANT_ALPHA,
  };
  return table[factor];
};

/** @hime5 effect-three.renderer.texture-formats.gpu-blend-factors */
const GPU_BLEND_FACTORS: Readonly<Record<BlendFactorMode, WebGpuBlendFactor>> = {
  zero: "zero",
  one: "one",
  "src-color": "src",
  "one-minus-src-color": "one-minus-src",
  "src-alpha": "src-alpha",
  "one-minus-src-alpha": "one-minus-src-alpha",
  "dst-alpha": "dst-alpha",
  "one-minus-dst-alpha": "one-minus-dst-alpha",
  "dst-color": "dst",
  "one-minus-dst-color": "one-minus-dst",
  "src-alpha-saturate": "src-alpha-saturated",
  "constant-color": "constant",
  "one-minus-constant-color": "one-minus-constant",
  "constant-alpha": "constant",
  "one-minus-constant-alpha": "one-minus-constant",
};

export const resolveGpuBlendFactor = (factor: BlendFactorMode): WebGpuBlendFactor =>
  GPU_BLEND_FACTORS[factor];

export const resolveGlFiltersForDesc = (
  gl: WebGL2RenderingContext,
  desc: TextureDescriptor,
  allowFloatLinear: boolean,
): readonly [number, number] => {
  const { element, stored, sampling } = texelFormat(desc.format);
  const isWide = isFloat32(stored) && Option.isSome(element);
  if (sampling === "uint" || sampling === "sint") {
    return [gl.NEAREST, gl.NEAREST];
  }
  if (isWide && !allowFloatLinear) {
    return [gl.NEAREST, gl.NEAREST];
  }
  const { filter } = resolveGpuFilterParts(desc.magFilter);
  return [resolveGlFilterMode(gl, desc.minFilter), resolveGlFilterMode(gl, filter)];
};

export const resolveGlWrapMode = (gl: WebGL2RenderingContext, mode: TextureWrapMode): number => {
  if (mode === "clamp-to-edge") {
    return gl.CLAMP_TO_EDGE;
  }
  if (mode === "mirrored-repeat") {
    return gl.MIRRORED_REPEAT;
  }
  return gl.REPEAT;
};

export const sliceTextureDataByByteOffset = (
  data: TextureDataArray,
  byteOffset: number,
): TextureDataArray => {
  const start = Math.max(NOTHING, Math.trunc(byteOffset)) / data.BYTES_PER_ELEMENT;
  return data.subarray(Math.floor(start));
};

const setUnpackParam = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{ pname: number; activeVal: number; resetVal: number }>,
): (() => void) => {
  gl.pixelStorei(spec.pname, spec.activeVal);
  return (): void => {
    gl.pixelStorei(spec.pname, spec.resetVal);
  };
};

const openGlUnpackStore = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{ bpp: number; rowPixels?: number; imageHeight?: number }>,
): readonly (() => void)[] => {
  const resets: (() => void)[] = [];
  if (spec.bpp < VEC4_SIZE) {
    resets.push(setUnpackParam(gl, { pname: gl.UNPACK_ALIGNMENT, activeVal: 1, resetVal: 4 }));
  }
  if (Predicate.isNotUndefined(spec.rowPixels) && spec.rowPixels > NOTHING) {
    resets.push(
      setUnpackParam(gl, {
        pname: gl.UNPACK_ROW_LENGTH,
        activeVal: spec.rowPixels,
        resetVal: 0,
      }),
    );
  }
  if (Predicate.isNotUndefined(spec.imageHeight) && spec.imageHeight > NOTHING) {
    resets.push(
      setUnpackParam(gl, {
        pname: gl.UNPACK_IMAGE_HEIGHT,
        activeVal: spec.imageHeight,
        resetVal: 0,
      }),
    );
  }
  return resets;
};

export const withGlUnpackStore = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{ bpp: number; rowPixels?: number; imageHeight?: number }>,
  run: () => void,
): WebGL2RenderingContext => {
  const resets = openGlUnpackStore(gl, spec);
  run();
  for (const reset of resets) {
    reset();
  }
  return gl;
};

export const canGenerateGlMipmapForFormat = (
  format: TextureFormat,
  caps?: Readonly<{ colorBufferFloat: boolean; textureFloatLinear: boolean }>,
): boolean => {
  if (!canDownsample({ format })) {
    return false;
  }
  if (!isFloatTextureFormat(format)) {
    return true;
  }
  if (Predicate.isUndefined(caps) || !caps.colorBufferFloat) {
    return false;
  }
  return !isFloat32(texelFormat(format).stored) || caps.textureFloatLinear;
};
