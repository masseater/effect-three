import {
  CUBE_FACES,
  NOTHING,
  NO_ITEMS,
  STEP,
  WHOLE,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Number as EffNumber, Option, Predicate } from "effect";

import {
  borrowedTexture,
  bytesPerPixelForFormat,
  canGenerateGlMipmapForFormat,
  resolveGlTextureTarget,
  sliceTextureDataByByteOffset,
  withGlUnpackStore,
} from "#/renderer/targets/index.ts";
import { hasGlMethod } from "#/renderer/webgl2/webgl2-acquire.ts";
import type { GlExtensions } from "#/renderer/webgl2/webgl2-acquire.ts";
import type {
  RenderTargetHandle,
  TextureDescriptor,
  TextureFormat,
  TextureHandleLike,
  TextureInput,
  TextureRegionUpload,
} from "#/types.ts";

import { glBlockColumns, glRegionPixels, resolveGlTexelFormat } from "./webgl2-formats.ts";
import type { GlTextureFormatInfo } from "./webgl2-formats.ts";
import { reuploadGlTexData } from "./webgl2-textures.ts";

const raiseMaxMipIfNeeded = (
  gl: WebGL2RenderingContext,
  target: number,
  mipLevel: number,
): void => {
  if (mipLevel <= NOTHING) {
    return;
  }
  if (hasGlMethod(gl, "getTexParameter")) {
    const current: unknown = gl.getTexParameter(target, gl.TEXTURE_MAX_LEVEL);
    if (Predicate.isNumber(current) && mipLevel <= current) {
      return;
    }
  }
  gl.texParameteri(target, gl.TEXTURE_MAX_LEVEL, mipLevel);
};

const buildUnpackSpec = (
  format: TextureFormat,
  region: TextureRegionUpload,
  dims: Readonly<{ width: number; height: number }>,
): Readonly<{ bpp: number; rowPixels: number; imageHeight: number }> => {
  const rawRow = glBlockColumns(format, region.bytesPerRow);
  let rowPixels = 0;
  if (rawRow > dims.width) {
    rowPixels = rawRow;
  }
  let imageHeight = 0;
  if (Predicate.isNotUndefined(region.rowsPerImage) && region.rowsPerImage > dims.height) {
    imageHeight = Math.trunc(region.rowsPerImage);
  }
  return { bpp: bytesPerPixelForFormat(format), rowPixels, imageHeight };
};

const regionTarget = (
  gl: WebGL2RenderingContext,
  kind: TextureDescriptor["kind"],
  layer: number,
): number => {
  if (kind !== "cube") {
    return resolveGlTextureTarget(gl, kind);
  }
  const face = EffNumber.clamp(Math.trunc(layer), { minimum: 0, maximum: CUBE_FACES - STEP });
  return gl.TEXTURE_CUBE_MAP_POSITIVE_X + face;
};

const regionSize = ({ size }: TextureRegionUpload): readonly [number, number, number] => [
  Math.max(WHOLE, Math.trunc(size[X_OFFSET])),
  Math.max(WHOLE, Math.trunc(size[Y_OFFSET])),
  Math.max(WHOLE, Math.trunc(size[Z_OFFSET])),
];

const writeGlRegionPixels = (
  gl: WebGL2RenderingContext,
  format: GlTextureFormatInfo,
  spec: Readonly<{ descriptor: TextureDescriptor; region: TextureRegionUpload; mipLevel: number }>,
): void => {
  const { descriptor, region, mipLevel } = spec;
  const [left, top, front] = region.origin ?? [NOTHING, NOTHING, NOTHING];
  const size = regionSize(region);
  const [width, height] = size;
  const target = regionTarget(gl, descriptor.kind, front);
  const bytes = sliceTextureDataByByteOffset(region.data, region.offset ?? NOTHING);
  const { type, view } = glRegionPixels(gl, descriptor.format, bytes);
  const corner = [target, mipLevel, left, top] as const;
  const isLayered = descriptor.kind === "array" || descriptor.kind === "3d";
  withGlUnpackStore(gl, buildUnpackSpec(descriptor.format, region, { width, height }), () => {
    if (isLayered && format.isBlock) {
      gl.compressedTexSubImage3D(...corner, front, ...size, format.internalFormat, view);
    } else if (isLayered) {
      gl.texSubImage3D(...corner, front, ...size, format.format, type, view);
    } else if (format.isBlock) {
      gl.compressedTexSubImage2D(...corner, width, height, format.internalFormat, view);
    } else {
      gl.texSubImage2D(...corner, width, height, format.format, type, view);
    }
  });
};

export const uploadGlTextureRegion = (
  gl: WebGL2RenderingContext,
  tex: WebGLTexture,
  spec: Readonly<{
    descriptor: TextureDescriptor;
    region: TextureRegionUpload;
    extensions?: GlExtensions | undefined;
  }>,
): void => {
  const target = resolveGlTextureTarget(gl, spec.descriptor.kind);
  const mipLevel = Math.max(NOTHING, Math.trunc(spec.region.mipLevel ?? NOTHING));
  gl.bindTexture(target, tex);
  raiseMaxMipIfNeeded(gl, target, mipLevel);
  const format = resolveGlTexelFormat(gl, spec.descriptor);
  if (Option.isNone(format)) {
    return;
  }
  writeGlRegionPixels(gl, format.value, { ...spec, mipLevel });
  if (
    mipLevel === NOTHING &&
    spec.descriptor.mipmaps &&
    canGenerateGlMipmapForFormat(spec.descriptor.format, spec.extensions)
  ) {
    gl.generateMipmap(target);
  }
};

export const syncDirtyGlHandleData = (
  gl: WebGL2RenderingContext,
  handle: TextureHandleLike,
  spec: Readonly<{
    texture: WebGLTexture;
    getVersion: () => number;
    setVersion: (ver: number) => void;
    clearFlags: (tex: TextureHandleLike) => void;
    extensions?: GlExtensions | undefined;
  }>,
): void => {
  if ("layerUpdates" in handle && handle.layerUpdates.size > NO_ITEMS) {
    reuploadGlTexData(gl, handle, {
      texture: spec.texture,
      layers: handle.layerUpdates,
      extensions: spec.extensions,
    });
    spec.setVersion(handle.version);
    spec.clearFlags(handle);
    return;
  }
  if (handle.version !== spec.getVersion() || handle.needsUpdate) {
    reuploadGlTexData(gl, handle, { texture: spec.texture, extensions: spec.extensions });
    spec.setVersion(handle.version);
    spec.clearFlags(handle);
  }
};

export const deleteGlResourceHandles = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{
    buffers: readonly WebGLBuffer[];
    vaos: readonly WebGLVertexArrayObject[];
    textures: ReadonlySet<WebGLTexture>;
    programs: readonly WebGLProgram[];
  }>,
): void => {
  for (const buf of spec.buffers) {
    gl.deleteBuffer(buf);
  }
  for (const vao of spec.vaos) {
    gl.deleteVertexArray(vao);
  }
  for (const tex of spec.textures) {
    gl.deleteTexture(tex);
  }
  for (const prog of spec.programs) {
    gl.deleteProgram(prog);
  }
};

const isGlTexture = (native: object): native is WebGLTexture =>
  typeof WebGLTexture !== "undefined" && native instanceof WebGLTexture;

export const borrowGlTexture = (input: TextureInput): Option.Option<WebGLTexture> =>
  borrowedTexture(input).pipe(Option.filter(isGlTexture));

const isTexInputObj = Predicate.compose(
  Predicate.isObject,
  (raw): raw is TextureInput & typeof raw =>
    "toDescriptor" in raw || ("id" in raw && "kind" in raw && "format" in raw),
);

const isRtHandleObj = Predicate.compose(
  Predicate.isObject,
  (raw): raw is RenderTargetHandle & typeof raw =>
    "attachments" in raw && "getAttachment" in raw && "id" in raw,
);

export const resolveGlRawTexture = (
  raw: unknown,
  lookup: Readonly<{
    byId: (id: string) => Option.Option<WebGLTexture>;
    fromRt: (rt: RenderTargetHandle) => Option.Option<WebGLTexture>;
    fromTex: (tex: TextureInput) => Option.Option<WebGLTexture>;
  }>,
): Option.Option<WebGLTexture> => {
  if (Predicate.isString(raw)) {
    return lookup.byId(raw);
  }
  if (isRtHandleObj(raw)) {
    return lookup.fromRt(raw);
  }
  if (
    Predicate.isObject(raw) &&
    "isCube" in raw &&
    "texture" in raw &&
    isTexInputObj(raw["texture"])
  ) {
    return lookup.fromTex(raw["texture"]);
  }
  if (isTexInputObj(raw)) {
    return lookup.fromTex(raw);
  }
  return Option.none();
};
