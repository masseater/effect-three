import { BYTE_MAX, EIGHT, FOUR, ONE, SIXTEEN, TWO, ZERO } from "@effect-three/core/numbers";
import { Number as EffNumber, Predicate } from "effect";

import type {
  BlendEquationMode,
  BlendFactorMode,
  DepthFuncMode,
  TextureDataArray,
  TextureDescriptor,
  TextureFilterMode,
  TextureFormat,
  TextureWrapMode,
  TextureKind,
} from "#/types.ts";

import type {
  WebGpuBlendFactor,
  WebGpuBlendOperation,
  WebGpuCompareFunction,
  WebGpuFilterMode,
  WebGpuTextureFormat,
} from "./scene-types.ts";

/** @hime5 effect-three.renderer.texture-formats.u16-max */
const U16_MAX = 65_535;

/** @hime5 effect-three.renderer.texture-formats.gl-format-info */
export interface GlTextureFormatInfo {
  readonly internalFormat: number;
  readonly format: number;
  readonly type: number;
  readonly bytesPerPixel: number;
  readonly isDepth: boolean;
  readonly isFloat: boolean;
}

const convertFloat32ToBytes = (data: Float32Array, out: Uint8Array<ArrayBuffer>): void => {
  for (let idx = ZERO; idx < data.length; idx += ONE) {
    const val = EffNumber.clamp(data[idx] ?? ZERO, { minimum: ZERO, maximum: ONE });
    out[idx] = Math.round(val * BYTE_MAX);
  }
};

export const textureDataToRgbaBytes = (data: TextureDataArray): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(new ArrayBuffer(data.length));
  if (data instanceof Uint8Array) {
    out.set(data);
    return out;
  }
  if (data instanceof Uint16Array) {
    for (let idx = ZERO; idx < data.length; idx += ONE) {
      out[idx] = Math.round(((data[idx] ?? ZERO) / U16_MAX) * BYTE_MAX);
    }
    return out;
  }
  convertFloat32ToBytes(data, out);
  return out;
};

/** @hime5 effect-three.renderer.texture-formats.bpp-table */
const FORMAT_BYTES_PER_PIXEL: Readonly<Record<TextureFormat, number>> = {
  r8unorm: ONE,
  rg8unorm: TWO,
  rgba8unorm: FOUR,
  rg16float: FOUR,
  rgba16float: EIGHT,
  rg32float: EIGHT,
  rgba32float: SIXTEEN,
  depth16unorm: TWO,
  depth24plus: FOUR,
  depth32float: FOUR,
  "bc7-rgba-unorm": FOUR,
  "astc-4x4-unorm": FOUR,
};

export const bytesPerPixelForFormat = (format: TextureFormat): number =>
  FORMAT_BYTES_PER_PIXEL[format];

export const isDepthTextureFormat = (format: TextureFormat): boolean =>
  format === "depth16unorm" || format === "depth24plus" || format === "depth32float";

export const isFloatTextureFormat = (format: TextureFormat): boolean =>
  format === "rgba16float" ||
  format === "rg16float" ||
  format === "rgba32float" ||
  format === "rg32float";

type TexelLayout = Pick<TextureDescriptor, "format" | "colorSpace" | "kind">;

export const isSrgbTexture = ({ format, colorSpace, kind }: TexelLayout): boolean =>
  format === "rgba8unorm" && colorSpace === "srgb" && kind !== "storage";

export const resolveGpuTextureFormat = (format: TextureFormat): WebGpuTextureFormat => format;

export const resolveGpuTexelFormat = (layout: TexelLayout): WebGpuTextureFormat => {
  if (isSrgbTexture(layout)) {
    return "rgba8unorm-srgb";
  }
  return resolveGpuTextureFormat(layout.format);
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

const resolveGlDepthFormat = (
  gl: WebGL2RenderingContext,
  format: TextureFormat,
): GlTextureFormatInfo => {
  if (format === "depth16unorm") {
    return {
      internalFormat: gl.DEPTH_COMPONENT16,
      format: gl.DEPTH_COMPONENT,
      type: gl.UNSIGNED_SHORT,
      bytesPerPixel: TWO,
      isDepth: true,
      isFloat: false,
    };
  }
  if (format === "depth32float") {
    return {
      internalFormat: gl.DEPTH_COMPONENT32F,
      format: gl.DEPTH_COMPONENT,
      type: gl.FLOAT,
      bytesPerPixel: FOUR,
      isDepth: true,
      isFloat: true,
    };
  }
  return {
    internalFormat: gl.DEPTH_COMPONENT24,
    format: gl.DEPTH_COMPONENT,
    type: gl.UNSIGNED_INT,
    bytesPerPixel: FOUR,
    isDepth: true,
    isFloat: false,
  };
};

const resolveGlFloatFormat = (
  gl: WebGL2RenderingContext,
  format: TextureFormat,
): GlTextureFormatInfo => {
  if (format === "rg32float") {
    return {
      internalFormat: gl.RG32F,
      format: gl.RG,
      type: gl.FLOAT,
      bytesPerPixel: EIGHT,
      isDepth: false,
      isFloat: true,
    };
  }
  if (format === "rgba16float") {
    return {
      internalFormat: gl.RGBA16F,
      format: gl.RGBA,
      type: gl.HALF_FLOAT,
      bytesPerPixel: EIGHT,
      isDepth: false,
      isFloat: true,
    };
  }
  if (format === "rg16float") {
    return {
      internalFormat: gl.RG16F,
      format: gl.RG,
      type: gl.HALF_FLOAT,
      bytesPerPixel: FOUR,
      isDepth: false,
      isFloat: true,
    };
  }
  return {
    internalFormat: gl.RGBA32F,
    format: gl.RGBA,
    type: gl.FLOAT,
    bytesPerPixel: SIXTEEN,
    isDepth: false,
    isFloat: true,
  };
};

export const resolveGlTextureFormat = (
  gl: WebGL2RenderingContext,
  format: TextureFormat,
): GlTextureFormatInfo => {
  if (isDepthTextureFormat(format)) {
    return resolveGlDepthFormat(gl, format);
  }
  if (isFloatTextureFormat(format)) {
    return resolveGlFloatFormat(gl, format);
  }
  if (format === "rg8unorm") {
    return {
      internalFormat: gl.RG8,
      format: gl.RG,
      type: gl.UNSIGNED_BYTE,
      bytesPerPixel: TWO,
      isDepth: false,
      isFloat: false,
    };
  }
  if (format === "r8unorm") {
    return {
      internalFormat: gl.R8,
      format: gl.RED,
      type: gl.UNSIGNED_BYTE,
      bytesPerPixel: ONE,
      isDepth: false,
      isFloat: false,
    };
  }
  return {
    internalFormat: gl.RGBA8,
    format: gl.RGBA,
    type: gl.UNSIGNED_BYTE,
    bytesPerPixel: FOUR,
    isDepth: false,
    isFloat: false,
  };
};

export const resolveGlTexelFormat = (
  gl: WebGL2RenderingContext,
  layout: TexelLayout,
): GlTextureFormatInfo => {
  const info = resolveGlTextureFormat(gl, layout.format);
  if (isSrgbTexture(layout)) {
    return { ...info, internalFormat: gl.SRGB8_ALPHA8 };
  }
  return info;
};

export const resolveGlFilterMode = (
  gl: WebGL2RenderingContext,
  mode: TextureFilterMode,
): number => {
  if (mode === "nearest") {
    return gl.NEAREST;
  }
  if (mode === "linear-mipmap-linear") {
    return gl.LINEAR_MIPMAP_LINEAR;
  }
  if (mode === "linear-mipmap-nearest") {
    return gl.LINEAR_MIPMAP_NEAREST;
  }
  return gl.LINEAR;
};

export const resolveGpuFilterParts = (
  mode: TextureFilterMode,
): Readonly<{ filter: WebGpuFilterMode; mipmap: WebGpuFilterMode }> => {
  if (mode === "nearest") {
    return { filter: "nearest", mipmap: "nearest" };
  }
  if (mode === "linear-mipmap-nearest") {
    return { filter: "linear", mipmap: "nearest" };
  }
  return { filter: "linear", mipmap: "linear" };
};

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

export const resolveGpuCompareFunc = (mode: DepthFuncMode): WebGpuCompareFunction => {
  if (mode === "never") {
    return "less";
  }
  if (mode === "equal") {
    return "less-equal";
  }
  if (mode === "not-equal") {
    return "always";
  }
  return mode;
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

export const resolveGpuBlendOperation = (eq: BlendEquationMode): WebGpuBlendOperation => eq;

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
};

export const resolveGpuBlendFactor = (factor: BlendFactorMode): WebGpuBlendFactor =>
  GPU_BLEND_FACTORS[factor];

export const resolveGlFiltersForDesc = (
  gl: WebGL2RenderingContext,
  desc: TextureDescriptor,
  allowFloatLinear: boolean,
): readonly [number, number] => {
  const isFloat32 = desc.format === "rgba32float" || desc.format === "rg32float";
  if (isFloat32 && !allowFloatLinear) {
    return [gl.NEAREST, gl.NEAREST];
  }
  let mag = resolveGlFilterMode(gl, desc.magFilter);
  if (mag === gl.LINEAR_MIPMAP_LINEAR || mag === gl.LINEAR_MIPMAP_NEAREST) {
    mag = gl.LINEAR;
  }
  return [resolveGlFilterMode(gl, desc.minFilter), mag];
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

export const prepareGlUploadData = (
  format: TextureFormat,
  raw: TextureDataArray,
): ArrayBufferView => {
  if (isFloatTextureFormat(format) || isDepthTextureFormat(format)) {
    return raw;
  }
  if ((format === "rg8unorm" || format === "r8unorm") && raw instanceof Uint8Array) {
    return raw;
  }
  return textureDataToRgbaBytes(raw);
};

export const resolveGlUploadType = (
  gl: WebGL2RenderingContext,
  fmt: GlTextureFormatInfo,
  data: ArrayBufferView | null,
): number => {
  if (fmt.type === gl.HALF_FLOAT && data instanceof Float32Array) {
    return gl.FLOAT;
  }
  return fmt.type;
};

const sliceTypedArrayRemain = (
  data: TextureDataArray,
  absOff: number,
  remain: number,
): ArrayBufferView => {
  if (data instanceof Float32Array) {
    return new Float32Array(data.buffer, absOff, Math.floor(remain / FOUR));
  }
  if (data instanceof Uint16Array) {
    return new Uint16Array(data.buffer, absOff, Math.floor(remain / TWO));
  }
  return new Uint8Array(data.buffer, absOff, remain);
};

export const sliceTextureDataByByteOffset = (
  data: TextureDataArray,
  byteOffset: number,
): ArrayBufferView => {
  const safeOff = Math.max(ZERO, Math.trunc(byteOffset));
  if (safeOff === ZERO) {
    return data;
  }
  const clampedOff = Math.min(safeOff, data.byteLength);
  return sliceTypedArrayRemain(data, data.byteOffset + clampedOff, data.byteLength - clampedOff);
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

export const withGlUnpackStore = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{ bpp: number; rowPixels?: number; imageHeight?: number }>,
  run: () => void,
): void => {
  const resets: (() => void)[] = [];
  if (spec.bpp < FOUR) {
    resets.push(setUnpackParam(gl, { pname: gl.UNPACK_ALIGNMENT, activeVal: ONE, resetVal: FOUR }));
  }
  if (Predicate.isNotUndefined(spec.rowPixels) && spec.rowPixels > ZERO) {
    resets.push(
      setUnpackParam(gl, {
        pname: gl.UNPACK_ROW_LENGTH,
        activeVal: spec.rowPixels,
        resetVal: ZERO,
      }),
    );
  }
  if (Predicate.isNotUndefined(spec.imageHeight) && spec.imageHeight > ZERO) {
    resets.push(
      setUnpackParam(gl, {
        pname: gl.UNPACK_IMAGE_HEIGHT,
        activeVal: spec.imageHeight,
        resetVal: ZERO,
      }),
    );
  }
  run();
  for (const reset of resets) {
    reset();
  }
};

export const canGenerateGlMipmapForFormat = (
  format: TextureFormat,
  caps?: Readonly<{ colorBufferFloat: boolean; textureFloatLinear: boolean }>,
): boolean => {
  if (isDepthTextureFormat(format)) {
    return false;
  }
  if (!isFloatTextureFormat(format)) {
    return true;
  }
  if (Predicate.isUndefined(caps) || !caps.colorBufferFloat) {
    return false;
  }
  if (format === "rgba32float" || format === "rg32float") {
    return caps.textureFloatLinear;
  }
  return true;
};
