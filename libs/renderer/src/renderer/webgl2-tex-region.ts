import { NINE, ONE, SIX, SIXTEEN, TWO, ZERO } from "@effect-three/core/numbers";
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
  TextureDataArray,
  TextureDescriptor,
  TextureFormat,
  TextureHandleLike,
  TextureInput,
  TextureRegionUpload,
} from "#/types.ts";

import { flattenTslUniformValue, normalizeTextureInput } from "./backend-shared.ts";
import type { UserTextureBinding, UserUniformBinding } from "./material-tsl-hooks.ts";
import {
  canGenerateGlMipmapForFormat,
  resolveGlTextureFormat,
  resolveGlTextureTarget,
  resolveGlUploadType,
  sliceTextureDataByByteOffset,
  withGlUnpackStore,
} from "./texture-formats.ts";
import type { GlTextureFormatInfo } from "./texture-formats.ts";
import { hasGlMethod } from "./webgl2-acquire.ts";
import type { GlExtensions } from "./webgl2-acquire.ts";
import { hasInputPixelData, uploadGlTexData } from "./webgl2-textures.ts";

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

const reuploadGlTexData = (
  gl: WebGL2RenderingContext,
  tex: WebGLTexture,
  spec: Readonly<{
    input: TextureInput;
    immutable: boolean;
    extensions?: GlExtensions | undefined;
  }>,
): void => {
  const desc = normalizeTextureInput(spec.input);
  const target = resolveGlTextureTarget(gl, desc.kind);
  gl.bindTexture(target, tex);
  uploadGlTexData(gl, desc, { input: spec.input, immutable: spec.immutable });
  if (
    desc.mipmaps &&
    hasInputPixelData(desc, spec.input) &&
    canGenerateGlMipmapForFormat(desc.format, spec.extensions)
  ) {
    gl.generateMipmap(target);
  }
};

const uploadSingleArrayLayer = (
  gl: WebGL2RenderingContext,
  rawData: TextureDataArray,
  spec: Readonly<{ layerIdx: number; width: number; height: number; fmt: GlTextureFormatInfo }>,
): void => {
  const byteOff = spec.layerIdx * spec.width * spec.height * spec.fmt.bytesPerPixel;
  const view = sliceTextureDataByByteOffset(rawData, byteOff);
  const glType = resolveGlUploadType(gl, spec.fmt, view);
  gl.texSubImage3D(
    gl.TEXTURE_2D_ARRAY,
    ZERO,
    ZERO,
    ZERO,
    spec.layerIdx,
    spec.width,
    spec.height,
    ONE,
    spec.fmt.format,
    glType,
    view,
  );
};

const uploadGlArrayLayers = (
  gl: WebGL2RenderingContext,
  tex: WebGLTexture,
  spec: Readonly<{
    desc: TextureDescriptor;
    layers: ReadonlySet<number>;
    extensions?: GlExtensions | undefined;
  }>,
): void => {
  if (Option.isNone(spec.desc.data)) {
    return;
  }
  const rawData = spec.desc.data.value;
  const fmt = resolveGlTextureFormat(gl, spec.desc.format);
  const width = Math.max(ONE, Math.trunc(spec.desc.width));
  const height = Math.max(ONE, Math.trunc(spec.desc.height));
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
  withGlUnpackStore(gl, { bpp: fmt.bytesPerPixel }, () => {
    for (const layerIdx of spec.layers) {
      if (layerIdx >= ZERO && layerIdx < spec.desc.depth) {
        uploadSingleArrayLayer(gl, rawData, { layerIdx, width, height, fmt });
      }
    }
  });
  if (spec.desc.mipmaps && canGenerateGlMipmapForFormat(spec.desc.format, spec.extensions)) {
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  }
};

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
  fmt: GlTextureFormatInfo,
  region: TextureRegionUpload,
  dims: Readonly<{ width: number; height: number }>,
): Readonly<{ bpp: number; rowPixels: number; imageHeight: number }> => {
  const rawRow = Math.floor(region.bytesPerRow / Math.max(ONE, fmt.bytesPerPixel));
  let rowPixels = ZERO;
  if (rawRow > dims.width) {
    rowPixels = rawRow;
  }
  let imageHeight = ZERO;
  if (Predicate.isNotUndefined(region.rowsPerImage) && region.rowsPerImage > dims.height) {
    imageHeight = Math.trunc(region.rowsPerImage);
  }
  return { bpp: fmt.bytesPerPixel, rowPixels, imageHeight };
};

const writeGlRegionPixels = (
  gl: WebGL2RenderingContext,
  target: number,
  spec: Readonly<{ descriptor: TextureDescriptor; region: TextureRegionUpload; mipLevel: number }>,
): void => {
  const fmt = resolveGlTextureFormat(gl, spec.descriptor.format);
  const origin = spec.region.origin ?? [ZERO, ZERO, ZERO];
  const width = Math.max(ONE, Math.trunc(spec.region.size[ZERO]));
  const height = Math.max(ONE, Math.trunc(spec.region.size[ONE]));
  const layers = Math.max(ONE, Math.trunc(spec.region.size[TWO]));
  const dataView = sliceTextureDataByByteOffset(spec.region.data, spec.region.offset ?? ZERO);
  const glType = resolveGlUploadType(gl, fmt, dataView);
  withGlUnpackStore(gl, buildUnpackSpec(fmt, spec.region, { width, height }), () => {
    if (spec.descriptor.kind === "array" || spec.descriptor.kind === "3d") {
      gl.texSubImage3D(
        target,
        spec.mipLevel,
        origin[ZERO],
        origin[ONE],
        origin[TWO],
        width,
        height,
        layers,
        fmt.format,
        glType,
        dataView,
      );
      return;
    }
    let uploadTarget = gl.TEXTURE_2D;
    if (spec.descriptor.kind === "cube") {
      const clamped = EffNumber.clamp(Math.trunc(origin[TWO]), {
        minimum: ZERO,
        maximum: SIX - ONE,
      });
      uploadTarget = gl.TEXTURE_CUBE_MAP_POSITIVE_X + clamped;
    }
    gl.texSubImage2D(
      uploadTarget,
      spec.mipLevel,
      origin[ZERO],
      origin[ONE],
      width,
      height,
      fmt.format,
      glType,
      dataView,
    );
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
  writeGlRegionPixels(gl, target, { descriptor: spec.descriptor, region: spec.region, mipLevel });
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
    immutable: boolean;
    getVersion: () => number;
    setVersion: (ver: number) => void;
    clearFlags: (tex: TextureHandleLike) => void;
    extensions?: GlExtensions | undefined;
  }>,
): void => {
  if ("layerUpdates" in handle && handle.layerUpdates.size > ZERO) {
    uploadGlArrayLayers(gl, spec.texture, {
      desc: normalizeTextureInput(handle),
      layers: handle.layerUpdates,
      extensions: spec.extensions,
    });
    spec.setVersion(handle.version);
    spec.clearFlags(handle);
    return;
  }
  if (handle.version !== spec.getVersion() || handle.needsUpdate) {
    reuploadGlTexData(gl, spec.texture, {
      input: handle,
      immutable: spec.immutable,
      extensions: spec.extensions,
    });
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
