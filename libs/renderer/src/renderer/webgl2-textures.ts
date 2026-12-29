import { BYTE_MAX, ONE, SIX, ZERO } from "@effect-three/core/numbers";
import { mipLevelCount } from "@effect-three/shading/textures";
import { Option, Predicate } from "effect";

import type { TextureDataArray, TextureDescriptor, TextureInput } from "#/types.ts";

import { isTextureHandle, normalizeTextureInput } from "./targets.ts";
import {
  canGenerateGlMipmapForFormat,
  isDepthTextureFormat,
  prepareGlUploadData,
  resolveGlDepthFunc,
  resolveGlFiltersForDesc,
  resolveGlTextureFormat,
  resolveGlTextureTarget,
  resolveGlUploadType,
  resolveGlWrapMode,
  withGlUnpackStore,
} from "./texture-formats.ts";
import type { GlTextureFormatInfo } from "./texture-formats.ts";
import { hasGlMethod } from "./webgl2-acquire.ts";
import type { GlExtensions } from "./webgl2-acquire.ts";

/** @hime5 effect-three.renderer.webgl2-tex.white-pixel */
const WHITE_PIXEL = new Uint8Array([BYTE_MAX, BYTE_MAX, BYTE_MAX, BYTE_MAX]);

/** @hime5 effect-three.renderer.webgl2-tex.gl-null */
export const GL_NULL = Option.getOrNull(Option.none());

const isInputDataReady = (input: TextureInput): boolean =>
  !(isTextureHandle(input) && "dataReady" in input && Predicate.isBoolean(input.dataReady)) ||
  input.dataReady;

const extractTexImageSource = (input: TextureInput): TexImageSource | undefined => {
  if (!isTextureHandle(input) || !("source" in input) || Predicate.isUndefined(input.source)) {
    return Option.getOrUndefined(Option.none());
  }
  const src: unknown = input.source;
  if (
    (typeof HTMLCanvasElement !== "undefined" && src instanceof HTMLCanvasElement) ||
    (typeof OffscreenCanvas !== "undefined" && src instanceof OffscreenCanvas)
  ) {
    return src;
  }
  return Option.getOrUndefined(Option.none());
};

const prepareUploadBytes = (desc: TextureDescriptor): ArrayBufferView | null => {
  if (Option.isNone(desc.data)) {
    return GL_NULL;
  }
  return prepareGlUploadData(desc.format, desc.data.value);
};

const readCubeFaces = (input: TextureInput): readonly (TextureDataArray | undefined)[] => {
  if (isTextureHandle(input) && "faces" in input) {
    return input.faces;
  }
  return [];
};

const hasCubeFaceData = (input: TextureInput): boolean => {
  for (const face of readCubeFaces(input)) {
    if (Predicate.isNotUndefined(face)) {
      return true;
    }
  }
  return false;
};

const resolveMipLevels = (desc: TextureDescriptor): number => {
  if (isDepthTextureFormat(desc.format) || desc.kind === "canvas") {
    return ONE;
  }
  return mipLevelCount(
    Math.max(ONE, Math.trunc(desc.width)),
    Math.max(ONE, Math.trunc(desc.height)),
  );
};

const allocStorage3D = (
  gl: WebGL2RenderingContext,
  target: number,
  desc: TextureDescriptor,
): boolean => {
  if (!hasGlMethod(gl, "texStorage3D")) {
    return false;
  }
  const fmt = resolveGlTextureFormat(gl, desc.format);
  gl.texStorage3D(
    target,
    resolveMipLevels(desc),
    fmt.internalFormat,
    Math.max(ONE, Math.trunc(desc.width)),
    Math.max(ONE, Math.trunc(desc.height)),
    Math.max(ONE, Math.trunc(desc.depth)),
  );
  return true;
};

const allocateStorageIfSupported = (
  gl: WebGL2RenderingContext,
  target: number,
  desc: TextureDescriptor,
): boolean => {
  if (desc.kind === "canvas") {
    return false;
  }
  if (desc.kind === "array" || desc.kind === "3d") {
    return allocStorage3D(gl, target, desc);
  }
  if (!hasGlMethod(gl, "texStorage2D")) {
    return false;
  }
  const fmt = resolveGlTextureFormat(gl, desc.format);
  gl.texStorage2D(
    target,
    resolveMipLevels(desc),
    fmt.internalFormat,
    Math.max(ONE, Math.trunc(desc.width)),
    Math.max(ONE, Math.trunc(desc.height)),
  );
  return true;
};

const write2DTargetPixels = (
  gl: WebGL2RenderingContext,
  target: number,
  spec: Readonly<{
    width: number;
    height: number;
    fmt: GlTextureFormatInfo;
    pixels: ArrayBufferView | null;
    immutable: boolean;
  }>,
): void => {
  const glType = resolveGlUploadType(gl, spec.fmt, spec.pixels);
  if (spec.immutable) {
    if (Predicate.isNotNull(spec.pixels)) {
      gl.texSubImage2D(
        target,
        ZERO,
        ZERO,
        ZERO,
        spec.width,
        spec.height,
        spec.fmt.format,
        glType,
        spec.pixels,
      );
    }
    return;
  }
  gl.texImage2D(
    target,
    ZERO,
    spec.fmt.internalFormat,
    spec.width,
    spec.height,
    ZERO,
    spec.fmt.format,
    glType,
    spec.pixels,
  );
};

const uploadCubeFaces = (
  gl: WebGL2RenderingContext,
  desc: TextureDescriptor,
  spec: Readonly<{ input: TextureInput; immutable: boolean }>,
): void => {
  const fmt = resolveGlTextureFormat(gl, desc.format);
  const width = Math.max(ONE, Math.trunc(desc.width));
  const height = Math.max(ONE, Math.trunc(desc.height));
  const faces = readCubeFaces(spec.input);
  withGlUnpackStore(gl, { bpp: fmt.bytesPerPixel }, () => {
    for (let idx = ZERO; idx < SIX; idx += ONE) {
      const faceData = faces[idx];
      let pixels: ArrayBufferView | null = GL_NULL;
      if (Predicate.isNotUndefined(faceData)) {
        pixels = prepareGlUploadData(desc.format, faceData);
      }
      write2DTargetPixels(gl, gl.TEXTURE_CUBE_MAP_POSITIVE_X + idx, {
        width,
        height,
        fmt,
        pixels,
        immutable: spec.immutable,
      });
    }
  });
};

const uploadCanvasTex = (
  gl: WebGL2RenderingContext,
  desc: TextureDescriptor,
  canvasSrc: TexImageSource,
): void => {
  const fmt = resolveGlTextureFormat(gl, desc.format);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, desc.flipY);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, desc.premultiplyAlpha);
  gl.texImage2D(gl.TEXTURE_2D, ZERO, fmt.internalFormat, fmt.format, fmt.type, canvasSrc);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
};

const upload3DOrArrayTex = (
  gl: WebGL2RenderingContext,
  desc: TextureDescriptor,
  spec: Readonly<{ input: TextureInput; immutable: boolean }>,
): void => {
  const target = resolveGlTextureTarget(gl, desc.kind);
  const fmt = resolveGlTextureFormat(gl, desc.format);
  const width = Math.max(ONE, Math.trunc(desc.width));
  const height = Math.max(ONE, Math.trunc(desc.height));
  const depth = Math.max(ONE, Math.trunc(desc.depth));
  let data: ArrayBufferView | null = GL_NULL;
  if (isInputDataReady(spec.input)) {
    data = prepareUploadBytes(desc);
  }
  const glType = resolveGlUploadType(gl, fmt, data);
  withGlUnpackStore(gl, { bpp: fmt.bytesPerPixel }, () => {
    if (spec.immutable) {
      if (Predicate.isNotNull(data)) {
        gl.texSubImage3D(
          target,
          ZERO,
          ZERO,
          ZERO,
          ZERO,
          width,
          height,
          depth,
          fmt.format,
          glType,
          data,
        );
      }
      return;
    }
    gl.texImage3D(
      target,
      ZERO,
      fmt.internalFormat,
      width,
      height,
      depth,
      ZERO,
      fmt.format,
      glType,
      data,
    );
  });
};

const resolveStandard2DBytes = (
  desc: TextureDescriptor,
  ready: boolean,
  dims: Readonly<{ width: number; height: number }>,
): ArrayBufferView | null => {
  if (!ready || isDepthTextureFormat(desc.format)) {
    return GL_NULL;
  }
  const data = prepareUploadBytes(desc);
  if (
    Predicate.isNull(data) &&
    dims.width === ONE &&
    dims.height === ONE &&
    desc.format === "rgba8unorm" &&
    desc.kind !== "storage"
  ) {
    return WHITE_PIXEL;
  }
  return data;
};

const uploadStandard2DTex = (
  gl: WebGL2RenderingContext,
  desc: TextureDescriptor,
  spec: Readonly<{ ready: boolean; immutable: boolean }>,
): void => {
  const width = Math.max(ONE, Math.trunc(desc.width));
  const height = Math.max(ONE, Math.trunc(desc.height));
  const fmt = resolveGlTextureFormat(gl, desc.format);
  const pixels = resolveStandard2DBytes(desc, spec.ready, { width, height });
  withGlUnpackStore(gl, { bpp: fmt.bytesPerPixel }, () => {
    write2DTargetPixels(gl, gl.TEXTURE_2D, {
      width,
      height,
      fmt,
      pixels,
      immutable: spec.immutable,
    });
  });
};

const applyAnisotropy = (gl: WebGL2RenderingContext, target: number, anisotropy: number): void => {
  if (anisotropy <= ONE || !hasGlMethod(gl, "getExtension")) {
    return;
  }
  const ext: unknown = gl.getExtension("EXT_texture_filter_anisotropic");
  if (Predicate.isObject(ext) && Predicate.isNumber(ext["TEXTURE_MAX_ANISOTROPY_EXT"])) {
    gl.texParameterf(target, ext["TEXTURE_MAX_ANISOTROPY_EXT"], anisotropy);
  }
};

const applyTexMipSettings = (
  gl: WebGL2RenderingContext,
  target: number,
  spec: Readonly<{ desc: TextureDescriptor; hasData: boolean; extensions?: GlExtensions }>,
): void => {
  let maxLevel = ZERO;
  if (spec.desc.mipmaps) {
    maxLevel = Math.max(ZERO, resolveMipLevels(spec.desc) - ONE);
  }
  gl.texParameteri(target, gl.TEXTURE_MAX_LEVEL, maxLevel);
  if (
    spec.desc.mipmaps &&
    spec.hasData &&
    canGenerateGlMipmapForFormat(spec.desc.format, spec.extensions)
  ) {
    gl.generateMipmap(target);
  }
};

const applyTexCompare = (
  gl: WebGL2RenderingContext,
  target: number,
  desc: TextureDescriptor,
): void => {
  applyAnisotropy(gl, target, desc.anisotropy);
  if (Option.isSome(desc.compareFunction)) {
    gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(
      target,
      gl.TEXTURE_COMPARE_FUNC,
      resolveGlDepthFunc(gl, desc.compareFunction.value),
    );
  }
};

const applyTexWrap = (
  gl: WebGL2RenderingContext,
  target: number,
  desc: TextureDescriptor,
): void => {
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, resolveGlWrapMode(gl, desc.wrapS));
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, resolveGlWrapMode(gl, desc.wrapT));
  if (desc.kind === "array" || desc.kind === "3d" || desc.kind === "cube") {
    gl.texParameteri(target, gl.TEXTURE_WRAP_R, resolveGlWrapMode(gl, desc.wrapR));
  }
};

const configureTexParams = (
  gl: WebGL2RenderingContext,
  target: number,
  spec: Readonly<{ desc: TextureDescriptor; hasData: boolean; extensions?: GlExtensions }>,
): void => {
  const { desc, extensions } = spec;
  const allowFloatLin = Predicate.isNotUndefined(extensions) && extensions.textureFloatLinear;
  const [min, mag] = resolveGlFiltersForDesc(gl, desc, allowFloatLin);
  applyTexWrap(gl, target, desc);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, mag);
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, min);
  applyTexCompare(gl, target, desc);
  applyTexMipSettings(gl, target, spec);
};

export const hasInputPixelData = (desc: TextureDescriptor, input: TextureInput): boolean => {
  if (!isInputDataReady(input)) {
    return false;
  }
  if (desc.kind === "cube") {
    return hasCubeFaceData(input);
  }
  return Option.isSome(desc.data) || desc.kind === "canvas";
};

const uploadNonCubeGlTex = (
  gl: WebGL2RenderingContext,
  desc: TextureDescriptor,
  spec: Readonly<{ input: TextureInput; immutable: boolean }>,
): void => {
  const canvasSrc = extractTexImageSource(spec.input);
  if (desc.kind === "canvas" && Predicate.isNotUndefined(canvasSrc)) {
    uploadCanvasTex(gl, desc, canvasSrc);
    return;
  }
  if (desc.kind === "array" || desc.kind === "3d") {
    upload3DOrArrayTex(gl, desc, spec);
    return;
  }
  uploadStandard2DTex(gl, desc, { ready: isInputDataReady(spec.input), immutable: spec.immutable });
};

export const uploadGlTexData = (
  gl: WebGL2RenderingContext,
  desc: TextureDescriptor,
  spec: Readonly<{ input: TextureInput; immutable: boolean }>,
): void => {
  if (desc.kind === "cube") {
    uploadCubeFaces(gl, desc, spec);
    return;
  }
  uploadNonCubeGlTex(gl, desc, spec);
};

const buildParamSpec = (
  desc: TextureDescriptor,
  hasData: boolean,
  extensions?: GlExtensions,
): Readonly<{ desc: TextureDescriptor; hasData: boolean; extensions?: GlExtensions }> => {
  if (Predicate.isNotUndefined(extensions)) {
    return { desc, hasData, extensions };
  }
  return { desc, hasData };
};

export const uploadSingleGlTex = (
  gl: WebGL2RenderingContext,
  input: TextureInput,
  extensions?: GlExtensions,
): Option.Option<Readonly<{ texture: WebGLTexture; immutable: boolean }>> => {
  const tex = gl.createTexture();
  if (Predicate.isNull(tex)) {
    return Option.none();
  }
  const desc = normalizeTextureInput(input);
  const target = resolveGlTextureTarget(gl, desc.kind);
  gl.bindTexture(target, tex);
  const immutable = allocateStorageIfSupported(gl, target, desc);
  uploadGlTexData(gl, desc, { input, immutable });
  configureTexParams(gl, target, buildParamSpec(desc, hasInputPixelData(desc, input), extensions));
  return Option.some({ texture: tex, immutable });
};

export const createWhiteGlTex = (gl: WebGL2RenderingContext): Option.Option<WebGLTexture> => {
  const tex = gl.createTexture();
  if (Predicate.isNull(tex)) {
    return Option.none();
  }
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(
    gl.TEXTURE_2D,
    ZERO,
    gl.RGBA8,
    ONE,
    ONE,
    ZERO,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    WHITE_PIXEL,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  return Option.some(tex);
};
