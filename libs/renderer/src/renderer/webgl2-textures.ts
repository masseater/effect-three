import { BYTE_MAX, ONE, ZERO } from "@effect-three/numbers";
import { mipLevelCount } from "@effect-three/shading/textures";
import { Option, Predicate } from "effect";

import type { TextureDescriptor, TextureInput } from "#/types.ts";

import { isTextureHandle, normalizeTextureInput } from "./targets.ts";
import {
  canGenerateGlMipmapForFormat,
  DEPTH_FORMATS,
  resolveGlDepthFunc,
  resolveGlFiltersForDesc,
  resolveGlTextureTarget,
  resolveGlWrapMode,
  withGlUnpackStore,
} from "./texture-formats.ts";
import {
  givenLevelCount,
  hasGivenLevels,
  sliceSource,
  uploadedSlices,
  whiteSource,
} from "./texture-slices.ts";
import type { SliceSource, TextureSlice } from "./texture-slices.ts";
import { hasGlMethod } from "./webgl2-acquire.ts";
import type { GlExtensions } from "./webgl2-acquire.ts";
import { resolveGlTexelFormat, resolveGlTextureFormat } from "./webgl2-formats.ts";
import type { GlTextureFormatInfo } from "./webgl2-formats.ts";

/** @hime5 effect-three.renderer.webgl2-tex.white-pixel */
const WHITE_PIXEL = new Uint8Array([BYTE_MAX, BYTE_MAX, BYTE_MAX, BYTE_MAX]);

/** @hime5 effect-three.renderer.webgl2-tex.gl-null */
export const GL_NULL = Option.getOrNull(Option.none());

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

/** @hime5 effect-three.renderer.webgl2-tex.source */
interface GlTextureSource {
  readonly source: SliceSource;
  readonly format: GlTextureFormatInfo;
}

const glSource = (gl: WebGL2RenderingContext, input: TextureInput): GlTextureSource => {
  const source = sliceSource(normalizeTextureInput(input), input);
  return resolveGlTexelFormat(gl, source.desc).pipe(
    Option.map((format) => ({ source, format })),
    Option.getOrElse(() => ({
      source: whiteSource(source),
      format: resolveGlTextureFormat(gl, "rgba8unorm"),
    })),
  );
};

const heldLevelCount = (source: SliceSource): number => {
  const { desc } = source;
  if (hasGivenLevels(source)) {
    return givenLevelCount(source);
  }
  if (DEPTH_FORMATS.has(desc.format)) {
    return ONE;
  }
  return mipLevelCount(desc.width, desc.height);
};

const isLayered = ({ kind }: Pick<TextureDescriptor, "kind">): boolean =>
  kind === "array" || kind === "3d";

const allocateStorage = (
  gl: WebGL2RenderingContext,
  target: number,
  { source, format }: GlTextureSource,
): void => {
  const { desc } = source;
  const levels = heldLevelCount(source);
  const width = Math.max(ONE, Math.trunc(desc.width));
  const height = Math.max(ONE, Math.trunc(desc.height));
  if (isLayered(desc)) {
    const depth = Math.max(ONE, Math.trunc(desc.depth));
    gl.texStorage3D(target, levels, format.internalFormat, width, height, depth);
    return;
  }
  gl.texStorage2D(target, levels, format.internalFormat, width, height);
};

const sliceTarget = (
  gl: WebGL2RenderingContext,
  { kind }: TextureDescriptor,
  { layer }: TextureSlice,
): number => {
  if (kind === "cube") {
    return gl.TEXTURE_CUBE_MAP_POSITIVE_X + layer;
  }
  return gl.TEXTURE_2D;
};

const writeLayer = (
  gl: WebGL2RenderingContext,
  target: number,
  { slice, format }: Readonly<{ slice: TextureSlice; format: GlTextureFormatInfo }>,
): void => {
  const { level, layer, width, height, data } = slice;
  const place = [target, level, ZERO, ZERO, layer, width, height, ONE] as const;
  if (format.isBlock) {
    gl.compressedTexSubImage3D(...place, format.internalFormat, data);
    return;
  }
  gl.texSubImage3D(...place, format.format, format.type, data);
};

const writeFlat = (
  gl: WebGL2RenderingContext,
  target: number,
  { slice, format }: Readonly<{ slice: TextureSlice; format: GlTextureFormatInfo }>,
): void => {
  const { level, width, height, data } = slice;
  const place = [target, level, ZERO, ZERO, width, height] as const;
  if (format.isBlock) {
    gl.compressedTexSubImage2D(...place, format.internalFormat, data);
    return;
  }
  gl.texSubImage2D(...place, format.format, format.type, data);
};

const uploadSlices = (
  gl: WebGL2RenderingContext,
  { source, format }: GlTextureSource,
  layers: Option.Option<ReadonlySet<number>>,
): void => {
  const { desc } = source;
  withGlUnpackStore(gl, { bpp: format.bytesPerPixel }, () => {
    for (const slice of uploadedSlices(source)) {
      if (isLayered(desc)) {
        if (Option.isNone(layers) || layers.value.has(slice.layer)) {
          writeLayer(gl, resolveGlTextureTarget(gl, desc.kind), { slice, format });
        }
      } else {
        writeFlat(gl, sliceTarget(gl, desc, slice), { slice, format });
      }
    }
  });
};

const uploadCanvasTex = (
  gl: WebGL2RenderingContext,
  desc: TextureDescriptor,
  { canvas, format }: Readonly<{ canvas: TexImageSource; format: GlTextureFormatInfo }>,
): void => {
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, desc.flipY);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, desc.premultiplyAlpha);
  gl.texImage2D(gl.TEXTURE_2D, ZERO, format.internalFormat, format.format, format.type, canvas);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
};

/** @hime5 effect-three.renderer.webgl2-tex.upload-options */
interface GlUploadOptions {
  readonly extensions?: GlExtensions | undefined;
  readonly layers?: ReadonlySet<number>;
}

const hasPixels = ({ desc, faces }: SliceSource): boolean =>
  desc.kind === "canvas" || givenLevelCount({ desc, faces }) > ZERO;

const canFillMips = (source: SliceSource, extensions?: GlExtensions): boolean =>
  source.desc.mipmaps &&
  !hasGivenLevels(source) &&
  canGenerateGlMipmapForFormat(source.desc.format, extensions);

const canvasOf = (desc: TextureDescriptor, input: TextureInput): Option.Option<TexImageSource> => {
  if (desc.kind !== "canvas") {
    return Option.none();
  }
  return Option.fromUndefinedOr(extractTexImageSource(input));
};

const fillTexture = (
  gl: WebGL2RenderingContext,
  input: TextureInput,
  { made, options }: Readonly<{ made: GlTextureSource; options: GlUploadOptions }>,
): void => {
  const { source, format } = made;
  const canvas = canvasOf(source.desc, input);
  if (Option.isSome(canvas)) {
    uploadCanvasTex(gl, source.desc, { canvas: canvas.value, format });
  } else {
    uploadSlices(gl, made, Option.fromUndefinedOr(options.layers));
  }
  if (hasPixels(source) && canFillMips(source, options.extensions)) {
    gl.generateMipmap(resolveGlTextureTarget(gl, source.desc.kind));
  }
};

export const reuploadGlTexData = (
  gl: WebGL2RenderingContext,
  input: TextureInput,
  spec: Readonly<{ texture: WebGLTexture }> & GlUploadOptions,
): void => {
  const made = glSource(gl, input);
  gl.bindTexture(resolveGlTextureTarget(gl, made.source.desc.kind), spec.texture);
  fillTexture(gl, input, { made, options: spec });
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

const highestLevel = (source: SliceSource, extensions?: GlExtensions): number => {
  if (hasGivenLevels(source)) {
    return givenLevelCount(source) - ONE;
  }
  if (canFillMips(source, extensions)) {
    return heldLevelCount(source) - ONE;
  }
  return ZERO;
};

const filtersFloats = (extensions?: GlExtensions): boolean =>
  Predicate.isNotUndefined(extensions) && extensions.textureFloatLinear;

const configureTexParams = (
  gl: WebGL2RenderingContext,
  source: SliceSource,
  extensions?: GlExtensions,
): void => {
  const { desc } = source;
  const target = resolveGlTextureTarget(gl, desc.kind);
  const [min, mag] = resolveGlFiltersForDesc(gl, desc, filtersFloats(extensions));
  applyTexWrap(gl, target, desc);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, mag);
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, min);
  gl.texParameteri(target, gl.TEXTURE_MAX_LEVEL, highestLevel(source, extensions));
  applyTexCompare(gl, target, desc);
};

const storeTexture = (
  gl: WebGL2RenderingContext,
  tex: WebGLTexture,
  { input, extensions }: Readonly<{ input: TextureInput; extensions: GlExtensions | undefined }>,
): void => {
  const made = glSource(gl, input);
  const { desc } = made.source;
  const target = resolveGlTextureTarget(gl, desc.kind);
  gl.bindTexture(target, tex);
  if (Option.isNone(canvasOf(desc, input))) {
    allocateStorage(gl, target, made);
  }
  fillTexture(gl, input, { made, options: { extensions } });
  configureTexParams(gl, made.source, extensions);
};

export const uploadSingleGlTex = (
  gl: WebGL2RenderingContext,
  input: TextureInput,
  extensions?: GlExtensions,
): Option.Option<WebGLTexture> => {
  const tex = gl.createTexture();
  if (Predicate.isNull(tex)) {
    return Option.none();
  }
  storeTexture(gl, tex, { input, extensions });
  return Option.some(tex);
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
