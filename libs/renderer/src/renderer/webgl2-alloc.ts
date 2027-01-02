import { FOUR, ONE, SIXTEEN, THREE, TWELVE, TWO, ZERO } from "@effect-three/core/numbers";
import { Array as EffArray, Option, Predicate, Record as EffRecord } from "effect";

import type { BufferAttribute, BufferGeometry } from "#/types.ts";

import { clampRangeByteLength } from "./scene-lights.ts";
import { extractGeometryData } from "./scene-utils.ts";
import {
  bytesPerElementOfView,
  extractVertexLayoutSchema,
  glElementTypeForView,
} from "./vertex-layout.ts";
import type { AttrUpdateRange, ExtraVertexAttribute, VertexLayoutSchema } from "./vertex-layout.ts";
import { GL_NULL } from "./webgl2-textures.ts";

export {
  allocPostPair,
  buildCustomGlRt,
  deleteCustomGlRt,
  deleteOffscreenTarget,
} from "./webgl2-fbo.ts";
export type { GlCustomRenderTarget, GlPostTargets } from "./webgl2-fbo.ts";

/** @hime5 effect-three.renderer.webgl2-alloc.mat4-stride */
const MAT4_BYTE_STRIDE = 64;

/** @hime5 effect-three.renderer.webgl2-alloc.tracked-buf */
interface TrackedGlBuf {
  readonly buffer: WebGLBuffer;
  readonly getVersion: () => number;
  readonly setVersion: (ver: number) => void;
  readonly getByteLength: () => number;
  readonly setByteLength: (len: number) => void;
}

/** @hime5 effect-three.renderer.webgl2-alloc.base-bufs */
interface GlBaseBuffers {
  readonly position: TrackedGlBuf;
  readonly normal: TrackedGlBuf;
  readonly uv: TrackedGlBuf;
  readonly index: TrackedGlBuf;
}

/** @hime5 effect-three.renderer.webgl2-alloc.vao-entry */
export interface GlVaoEntry {
  readonly vao: WebGLVertexArrayObject;
  readonly getIndexCount: () => number;
  readonly setIndexCount: (count: number) => void;
  readonly schema: VertexLayoutSchema;
  readonly baseBuffers: GlBaseBuffers;
  readonly extraBuffers: readonly TrackedGlBuf[];
}

const makeTrackedGlBuf = (
  buffer: WebGLBuffer,
  initialVersion: number,
  initialByteLength: number,
): TrackedGlBuf => {
  let ver = initialVersion;
  let byteLen = initialByteLength;
  return {
    buffer,
    getVersion: (): number => ver,
    setVersion: (next: number): void => {
      ver = next;
    },
    getByteLength: (): number => byteLen,
    setByteLength: (next: number): void => {
      byteLen = next;
    },
  };
};

const resolveGlBufUsage = (gl: WebGL2RenderingContext, attr?: BufferAttribute): number => {
  if (Predicate.isUndefined(attr)) {
    return gl.STATIC_DRAW;
  }
  const { dynamic = false, usage } = attr;
  if (dynamic && usage === "static-draw") {
    return gl.DYNAMIC_DRAW;
  }
  const table: Readonly<Record<typeof usage, number>> = {
    "static-draw": gl.STATIC_DRAW,
    "dynamic-draw": gl.DYNAMIC_DRAW,
    "stream-draw": gl.STREAM_DRAW,
    "static-read": gl.STATIC_READ,
    "dynamic-read": gl.DYNAMIC_READ,
    "stream-read": gl.STREAM_READ,
    "static-copy": gl.STATIC_COPY,
    "dynamic-copy": gl.DYNAMIC_COPY,
    "stream-copy": gl.STREAM_COPY,
  };
  return table[usage];
};

const readAttrVersion = (attr?: BufferAttribute): number => {
  if (Predicate.isNotUndefined(attr) && "version" in attr && Predicate.isNumber(attr.version)) {
    return attr.version;
  }
  return ZERO;
};

const readAttrUpdateRanges = (attr: BufferAttribute): readonly AttrUpdateRange[] => {
  if (!("updateRanges" in attr) || !EffArray.isArray(attr.updateRanges)) {
    return [];
  }
  const out: AttrUpdateRange[] = [];
  for (const item of attr.updateRanges) {
    if (
      Predicate.isObject(item) &&
      Predicate.isNumber(item["start"]) &&
      Predicate.isNumber(item["count"])
    ) {
      out.push({ start: item["start"], count: item["count"] });
    }
  }
  return out;
};

export const bindAttribBuffer = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{
    location: number;
    size: number;
    data: Float32Array;
    buffer: WebGLBuffer;
    usage?: number;
  }>,
): void => {
  gl.bindBuffer(gl.ARRAY_BUFFER, spec.buffer);
  gl.bufferData(gl.ARRAY_BUFFER, spec.data, spec.usage ?? gl.STATIC_DRAW);
  gl.enableVertexAttribArray(spec.location);
  gl.vertexAttribPointer(spec.location, spec.size, gl.FLOAT, false, ZERO, ZERO);
};

const bindExtraGlAttribute = (
  gl: WebGL2RenderingContext,
  attr: ExtraVertexAttribute,
  buffer: WebGLBuffer,
): void => {
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, attr.array, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(attr.location);
  const elemType = glElementTypeForView(gl, attr.array);
  if (attr.isInteger) {
    gl.vertexAttribIPointer(attr.location, attr.itemSize, elemType, ZERO, ZERO);
  } else {
    gl.vertexAttribPointer(attr.location, attr.itemSize, elemType, attr.normalized, ZERO, ZERO);
  }
  if (attr.stepMode === "instance") {
    gl.vertexAttribDivisor(attr.location, ONE);
  }
};

const uploadPartialGlRanges = (
  gl: WebGL2RenderingContext,
  target: number,
  spec: Readonly<{ data: ArrayBufferView; ranges: readonly AttrUpdateRange[] }>,
): void => {
  const elemBytes = bytesPerElementOfView(spec.data);
  const bytes = new Uint8Array(spec.data.buffer, spec.data.byteOffset, spec.data.byteLength);
  for (const range of spec.ranges) {
    const byteOff = Math.max(ZERO, Math.trunc(range.start) * elemBytes);
    const byteLen = clampRangeByteLength(
      bytes.byteLength,
      byteOff,
      Math.trunc(range.count) * elemBytes,
    );
    if (byteLen > ZERO) {
      gl.bufferSubData(target, byteOff, bytes.subarray(byteOff, byteOff + byteLen));
    }
  }
};

const writeGlBufferData = (
  gl: WebGL2RenderingContext,
  tracked: TrackedGlBuf,
  spec: Readonly<{ target: number; data: ArrayBufferView; ranges: readonly AttrUpdateRange[] }>,
): void => {
  gl.bindBuffer(spec.target, tracked.buffer);
  if (spec.data.byteLength !== tracked.getByteLength()) {
    gl.bufferData(spec.target, spec.data, gl.DYNAMIC_DRAW);
    tracked.setByteLength(spec.data.byteLength);
    return;
  }
  if (spec.ranges.length === ZERO) {
    gl.bufferSubData(spec.target, ZERO, spec.data);
    return;
  }
  uploadPartialGlRanges(gl, spec.target, { data: spec.data, ranges: spec.ranges });
};

const syncTrackedGlView = (
  gl: WebGL2RenderingContext,
  tracked: TrackedGlBuf,
  spec: Readonly<{
    target: number;
    data: ArrayBufferView;
    version: number;
    ranges: readonly AttrUpdateRange[];
  }>,
): void => {
  if (spec.version === tracked.getVersion()) {
    return;
  }
  tracked.setVersion(spec.version);
  writeGlBufferData(gl, tracked, spec);
};

export const syncGlExtraRanges = (
  gl: WebGL2RenderingContext,
  tracked: TrackedGlBuf,
  attr: ExtraVertexAttribute,
): void => {
  syncTrackedGlView(gl, tracked, {
    target: gl.ARRAY_BUFFER,
    data: attr.array,
    version: attr.version,
    ranges: attr.updateRanges,
  });
};

const toFloat32Data = (raw: BufferAttribute["array"]): Float32Array => {
  if (raw instanceof Float32Array) {
    return raw;
  }
  return Float32Array.from(raw);
};

const toUint32Data = (raw: BufferAttribute["array"]): Uint32Array => {
  if (raw instanceof Uint32Array) {
    return raw;
  }
  return Uint32Array.from(raw);
};

const syncNamedBaseAttr = (
  gl: WebGL2RenderingContext,
  tracked: TrackedGlBuf,
  attrOpt: Option.Option<BufferAttribute>,
): void => {
  if (Option.isNone(attrOpt)) {
    return;
  }
  const attr = attrOpt.value;
  const ver = readAttrVersion(attr);
  if (ver === tracked.getVersion()) {
    return;
  }
  syncTrackedGlView(gl, tracked, {
    target: gl.ARRAY_BUFFER,
    data: toFloat32Data(attr.array),
    version: ver,
    ranges: readAttrUpdateRanges(attr),
  });
};

const syncIndexBaseBuffer = (
  gl: WebGL2RenderingContext,
  entry: GlVaoEntry,
  idxOpt: Option.Option<BufferAttribute>,
): void => {
  if (Option.isNone(idxOpt)) {
    return;
  }
  const ver = readAttrVersion(idxOpt.value);
  if (ver === entry.baseBuffers.index.getVersion()) {
    return;
  }
  const idxData = toUint32Data(idxOpt.value.array);
  gl.bindVertexArray(entry.vao);
  syncTrackedGlView(gl, entry.baseBuffers.index, {
    target: gl.ELEMENT_ARRAY_BUFFER,
    data: idxData,
    version: ver,
    ranges: readAttrUpdateRanges(idxOpt.value),
  });
  entry.setIndexCount(idxData.length);
  gl.bindVertexArray(GL_NULL);
};

export const syncGlBaseBuffers = (
  gl: WebGL2RenderingContext,
  entry: GlVaoEntry,
  geometry: BufferGeometry,
): void => {
  syncNamedBaseAttr(gl, entry.baseBuffers.position, EffRecord.get(geometry.attributes, "position"));
  syncNamedBaseAttr(gl, entry.baseBuffers.normal, EffRecord.get(geometry.attributes, "normal"));
  syncNamedBaseAttr(gl, entry.baseBuffers.uv, EffRecord.get(geometry.attributes, "uv"));
  syncIndexBaseBuffer(gl, entry, geometry.index);
};

export const bindGlInstanceMatrices = (
  gl: WebGL2RenderingContext,
  instBuffer: WebGLBuffer,
  matrices: Float32Array,
): void => {
  gl.bindBuffer(gl.ARRAY_BUFFER, instBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, matrices, gl.DYNAMIC_DRAW);
  for (let col = ZERO; col < FOUR; col += ONE) {
    const loc = TWELVE + col;
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, FOUR, gl.FLOAT, false, MAT4_BYTE_STRIDE, col * SIXTEEN);
    gl.vertexAttribDivisor(loc, ONE);
  }
};

export const unbindGlInstanceMatrices = (gl: WebGL2RenderingContext): void => {
  for (let col = ZERO; col < FOUR; col += ONE) {
    const loc = TWELVE + col;
    gl.vertexAttribDivisor(loc, ZERO);
    gl.disableVertexAttribArray(loc);
  }
};

const allocStandardBuffers = (
  gl: WebGL2RenderingContext,
): Option.Option<readonly [WebGLBuffer, WebGLBuffer, WebGLBuffer, WebGLBuffer]> => {
  const b0 = gl.createBuffer();
  const b1 = gl.createBuffer();
  const b2 = gl.createBuffer();
  const b3 = gl.createBuffer();
  if (
    Predicate.isNull(b0) ||
    Predicate.isNull(b1) ||
    Predicate.isNull(b2) ||
    Predicate.isNull(b3)
  ) {
    return Option.none();
  }
  return Option.some([b0, b1, b2, b3]);
};

const uploadExtraVaoBuffers = (
  gl: WebGL2RenderingContext,
  extras: readonly ExtraVertexAttribute[],
): Readonly<{ buffers: readonly WebGLBuffer[]; tracked: readonly TrackedGlBuf[] }> => {
  const buffers: WebGLBuffer[] = [];
  const tracked: TrackedGlBuf[] = [];
  for (const attr of extras) {
    const extraBuf = gl.createBuffer();
    if (Predicate.isNotNull(extraBuf)) {
      bindExtraGlAttribute(gl, attr, extraBuf);
      buffers.push(extraBuf);
      tracked.push(makeTrackedGlBuf(extraBuf, attr.version, attr.array.byteLength));
    }
  }
  return { buffers, tracked };
};

const bindSingleBaseStream = (
  gl: WebGL2RenderingContext,
  buffer: WebGLBuffer,
  spec: Readonly<{
    location: number;
    size: number;
    data: Float32Array;
    attr?: BufferAttribute | undefined;
  }>,
): TrackedGlBuf => {
  bindAttribBuffer(gl, {
    location: spec.location,
    size: spec.size,
    data: spec.data,
    buffer,
    usage: resolveGlBufUsage(gl, spec.attr),
  });
  return makeTrackedGlBuf(buffer, readAttrVersion(spec.attr), spec.data.byteLength);
};

const bindBaseVaoStreams = (
  gl: WebGL2RenderingContext,
  bufs: readonly [WebGLBuffer, WebGLBuffer, WebGLBuffer, WebGLBuffer],
  spec: Readonly<{ data: ReturnType<typeof extractGeometryData>; geometry: BufferGeometry }>,
): GlBaseBuffers => {
  const [posBuf, normBuf, uvBuf, idxBuf] = bufs;
  const idxAttr = Option.getOrUndefined(spec.geometry.index);
  const position = bindSingleBaseStream(gl, posBuf, {
    location: ZERO,
    size: THREE,
    data: spec.data.positions,
    attr: Option.getOrUndefined(EffRecord.get(spec.geometry.attributes, "position")),
  });
  const normal = bindSingleBaseStream(gl, normBuf, {
    location: ONE,
    size: THREE,
    data: spec.data.normals,
    attr: Option.getOrUndefined(EffRecord.get(spec.geometry.attributes, "normal")),
  });
  const uv = bindSingleBaseStream(gl, uvBuf, {
    location: TWO,
    size: TWO,
    data: spec.data.uvs,
    attr: Option.getOrUndefined(EffRecord.get(spec.geometry.attributes, "uv")),
  });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, spec.data.indices, resolveGlBufUsage(gl, idxAttr));
  return {
    position,
    normal,
    uv,
    index: makeTrackedGlBuf(idxBuf, readAttrVersion(idxAttr), spec.data.indices.byteLength),
  };
};

const buildVaoEntry = (
  vao: WebGLVertexArrayObject,
  initialCount: number,
  parts: Readonly<{
    schema: VertexLayoutSchema;
    baseBuffers: GlBaseBuffers;
    extraBuffers: readonly TrackedGlBuf[];
  }>,
): GlVaoEntry => {
  let count = initialCount;
  return {
    vao,
    getIndexCount: (): number => count,
    setIndexCount: (next: number): void => {
      count = next;
    },
    ...parts,
  };
};

const populateUploadedVao = (
  gl: WebGL2RenderingContext,
  vao: WebGLVertexArrayObject,
  spec: Readonly<{
    bufs: readonly [WebGLBuffer, WebGLBuffer, WebGLBuffer, WebGLBuffer];
    geometry: BufferGeometry;
  }>,
): Readonly<{ entry: GlVaoEntry; buffers: readonly WebGLBuffer[] }> => {
  const data = extractGeometryData(spec.geometry);
  const schema = extractVertexLayoutSchema(spec.geometry);
  gl.bindVertexArray(vao);
  const baseBuffers = bindBaseVaoStreams(gl, spec.bufs, { data, geometry: spec.geometry });
  const extra = uploadExtraVaoBuffers(gl, schema.extras);
  gl.bindVertexArray(GL_NULL);
  return {
    entry: buildVaoEntry(vao, data.indexCount, {
      schema,
      baseBuffers,
      extraBuffers: extra.tracked,
    }),
    buffers: [...spec.bufs, ...extra.buffers],
  };
};

export const uploadVaoBuffers = (
  gl: WebGL2RenderingContext,
  geometry: BufferGeometry,
): Option.Option<Readonly<{ entry: GlVaoEntry; buffers: readonly WebGLBuffer[] }>> => {
  const vao = gl.createVertexArray();
  const bufs = allocStandardBuffers(gl);
  if (Predicate.isNull(vao) || Option.isNone(bufs)) {
    return Option.none();
  }
  return Option.some(populateUploadedVao(gl, vao, { bufs: bufs.value, geometry }));
};
