import { NINE, ONE, SIX, SIXTEEN, TWO, ZERO } from "@effect-three/numbers";
import {
  Array as EffArray,
  Number as EffNumber,
  Option,
  Predicate,
  Record as EffRecord,
  String as EffString,
} from "effect";

import type {
  RenderTargetHandle,
  TextureDescriptor,
  TextureFormat,
  TextureHandleLike,
  TextureInput,
  TextureRegionUpload,
} from "#/types.ts";

import { flattenTslUniformValue } from "./backend-shared.ts";
import type { UserTextureBinding, UserUniformBinding } from "./material-tsl-hooks.ts";
import {
  bytesPerPixelForFormat,
  canGenerateGlMipmapForFormat,
  resolveGlTextureTarget,
  sliceTextureDataByByteOffset,
  withGlUnpackStore,
} from "./texture-formats.ts";
import { hasGlMethod } from "./webgl2-acquire.ts";
import type { GlExtensions } from "./webgl2-acquire.ts";
import { glBlockColumns, glRegionPixels, resolveGlTexelFormat } from "./webgl2-formats.ts";
import type { GlTextureFormatInfo } from "./webgl2-formats.ts";
import { reuploadGlTexData } from "./webgl2-textures.ts";

/** @hime5 effect-three.renderer.webgl2-tex-region.user-uniform */
export type GlUserUniformEntry = UserUniformBinding;

/** @hime5 effect-three.renderer.webgl2-tex-region.user-texture */
export type GlUserTextureEntry = UserTextureBinding;

/** @hime5 effect-three.renderer.webgl2-tex-region.uniform-uploader */
type GlUniformUploader = (
  gl: WebGL2RenderingContext,
  loc: WebGLUniformLocation,
  nums: readonly number[],
) => void;

const raiseMaxMipIfNeeded = (
  gl: WebGL2RenderingContext,
  target: number,
  mipLevel: number,
): void => {
  if (mipLevel <= ZERO) {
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
  let rowPixels = ZERO;
  if (rawRow > dims.width) {
    rowPixels = rawRow;
  }
  let imageHeight = ZERO;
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
  const face = EffNumber.clamp(Math.trunc(layer), { minimum: ZERO, maximum: SIX - ONE });
  return gl.TEXTURE_CUBE_MAP_POSITIVE_X + face;
};

const regionSize = ({ size }: TextureRegionUpload): readonly [number, number, number] => [
  Math.max(ONE, Math.trunc(size[ZERO])),
  Math.max(ONE, Math.trunc(size[ONE])),
  Math.max(ONE, Math.trunc(size[TWO])),
];

const writeGlRegionPixels = (
  gl: WebGL2RenderingContext,
  format: GlTextureFormatInfo,
  spec: Readonly<{ descriptor: TextureDescriptor; region: TextureRegionUpload; mipLevel: number }>,
): void => {
  const { descriptor, region, mipLevel } = spec;
  const [left, top, front] = region.origin ?? [ZERO, ZERO, ZERO];
  const size = regionSize(region);
  const [width, height] = size;
  const target = regionTarget(gl, descriptor.kind, front);
  const bytes = sliceTextureDataByByteOffset(region.data, region.offset ?? ZERO);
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
  const mipLevel = Math.max(ZERO, Math.trunc(spec.region.mipLevel ?? ZERO));
  gl.bindTexture(target, tex);
  raiseMaxMipIfNeeded(gl, target, mipLevel);
  const format = resolveGlTexelFormat(gl, spec.descriptor);
  if (Option.isNone(format)) {
    return;
  }
  writeGlRegionPixels(gl, format.value, { ...spec, mipLevel });
  if (
    mipLevel === ZERO &&
    spec.descriptor.mipmaps &&
    canGenerateGlMipmapForFormat(spec.descriptor.format, spec.extensions)
  ) {
    gl.generateMipmap(target);
  }
};

const toI32 = (nums: readonly number[]): Int32Array =>
  Int32Array.from(nums, (val) => Math.trunc(val));

const toU32 = (nums: readonly number[]): Uint32Array =>
  Uint32Array.from(nums, (val) => Math.max(ZERO, Math.trunc(val)));

const padF32 = (nums: readonly number[], minLen: number): Float32Array => {
  const padded = new Float32Array(Math.max(minLen, nums.length));
  padded.set(nums);
  return padded;
};

/** @hime5 effect-three.renderer.webgl2-tex-region.uniform-uploaders */
const GL_UNIFORM_UPLOADERS: Readonly<Record<string, GlUniformUploader>> = {
  int: (gl, loc, nums) => {
    gl.uniform1iv(loc, toI32(nums));
  },
  bool: (gl, loc, nums) => {
    gl.uniform1iv(loc, toI32(nums));
  },
  uint: (gl, loc, nums) => {
    gl.uniform1uiv(loc, toU32(nums));
  },
  ivec2: (gl, loc, nums) => {
    gl.uniform2iv(loc, toI32(nums));
  },
  uvec2: (gl, loc, nums) => {
    gl.uniform2uiv(loc, toU32(nums));
  },
  uvec3: (gl, loc, nums) => {
    gl.uniform3uiv(loc, toU32(nums));
  },
  vec2: (gl, loc, nums) => {
    gl.uniform2fv(loc, Float32Array.from(nums));
  },
  vec3: (gl, loc, nums) => {
    gl.uniform3fv(loc, Float32Array.from(nums));
  },
  vec4: (gl, loc, nums) => {
    gl.uniform4fv(loc, Float32Array.from(nums));
  },
  mat3: (gl, loc, nums) => {
    gl.uniformMatrix3fv(loc, false, padF32(nums, NINE));
  },
  mat4: (gl, loc, nums) => {
    gl.uniformMatrix4fv(loc, false, padF32(nums, SIXTEEN));
  },
};

export const bindGlUserUniforms = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  uniforms: readonly GlUserUniformEntry[],
): void => {
  for (const entry of uniforms) {
    const loc = gl.getUniformLocation(program, entry.name);
    if (Predicate.isNotNull(loc)) {
      const baseType = EffString.replace("[]", "")(entry.type);
      const nums = flattenTslUniformValue(entry.readValue());
      const uploader = EffRecord.get(GL_UNIFORM_UPLOADERS, baseType);
      if (Option.isSome(uploader)) {
        uploader.value(gl, loc, nums);
      } else {
        gl.uniform1fv(loc, Float32Array.from(nums));
      }
    }
  }
};

const targetForUserTexKind = (
  gl: WebGL2RenderingContext,
  kind: GlUserTextureEntry["kind"],
): number => {
  if (kind === "2d-array") {
    return gl.TEXTURE_2D_ARRAY;
  }
  if (kind === "cube" || kind === "cube-compare") {
    return gl.TEXTURE_CUBE_MAP;
  }
  return gl.TEXTURE_2D;
};

const setUserTexUniforms = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  spec: Readonly<{ name: string; unit: number; topDown: boolean }>,
): void => {
  const loc = gl.getUniformLocation(program, spec.name);
  if (Predicate.isNotNull(loc)) {
    gl.uniform1i(loc, spec.unit);
  }
  const topDownLoc = gl.getUniformLocation(program, `uTopDown_${spec.name}`);
  if (Predicate.isNotNull(topDownLoc)) {
    gl.uniform1f(topDownLoc, Number(spec.topDown));
  }
};

const bindSingleUserTex = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  spec: Readonly<{
    entry: GlUserTextureEntry;
    unit: number;
    texOpt: Option.Option<WebGLTexture>;
    whiteTexture: Option.Option<WebGLTexture>;
    isTargetTexture: (texture: WebGLTexture) => boolean;
  }>,
): void => {
  const glTarget = targetForUserTexKind(gl, spec.entry.kind);
  gl.activeTexture(gl.TEXTURE0 + spec.unit);
  if (Option.isSome(spec.texOpt)) {
    gl.bindTexture(glTarget, spec.texOpt.value);
    if (spec.entry.kind === "depth-compare" || spec.entry.kind === "cube-compare") {
      gl.texParameteri(glTarget, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    }
  } else if (glTarget === gl.TEXTURE_2D && Option.isSome(spec.whiteTexture)) {
    gl.bindTexture(gl.TEXTURE_2D, spec.whiteTexture.value);
  }
  setUserTexUniforms(gl, program, {
    name: spec.entry.name,
    unit: spec.unit,
    topDown: Option.exists(spec.texOpt, spec.isTargetTexture),
  });
};

export const bindGlUserTextures = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  spec: Readonly<{
    textures: readonly GlUserTextureEntry[];
    resolveTexture: (raw: unknown) => Option.Option<WebGLTexture>;
    whiteTexture: Option.Option<WebGLTexture>;
    isTargetTexture: (texture: WebGLTexture) => boolean;
  }>,
): void => {
  gl.activeTexture(gl.TEXTURE0 + TWO);
  const resolved = EffArray.map((entry: GlUserTextureEntry) => ({
    entry,
    texOpt: spec.resolveTexture(entry.getTexture()),
  }))(spec.textures);
  for (const [idx, { entry, texOpt }] of resolved.entries()) {
    bindSingleUserTex(gl, program, {
      entry,
      unit: TWO + idx,
      texOpt,
      whiteTexture: spec.whiteTexture,
      isTargetTexture: spec.isTargetTexture,
    });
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
  if ("layerUpdates" in handle && handle.layerUpdates.size > ZERO) {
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

export const resolveGlRtReadFormat = (target: RenderTargetHandle): TextureFormat => {
  const firstAtt = target.attachments[ZERO];
  if (Predicate.isNotUndefined(firstAtt)) {
    return firstAtt.format;
  }
  return target.format;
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

const isTexInputObj = (raw: unknown): raw is TextureInput =>
  Predicate.isObject(raw) &&
  ("toDescriptor" in raw || ("id" in raw && "kind" in raw && "format" in raw));

const isRtHandleObj = (raw: unknown): raw is RenderTargetHandle =>
  Predicate.isObject(raw) && "attachments" in raw && "getAttachment" in raw && "id" in raw;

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
