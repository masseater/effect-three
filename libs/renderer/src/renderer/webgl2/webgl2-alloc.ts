import { NOTHING, NO_ITEMS, VEC2_SIZE, VEC3_SIZE } from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate, Record as EffRecord } from "effect";

import type { BufferAttribute, BufferGeometry } from "#/renderer/contract.ts";
import { clampRangeByteLength } from "#/renderer/frame-state/index.ts";
import { extractGeometryData } from "#/renderer/scene-collect/index.ts";
import {
  bytesPerElementOfView,
  extractVertexLayoutSchema,
  floatComponents,
  glElementTypeForView,
} from "#/renderer/scene-input/index.ts";
import type {
  AttrUpdateRange,
  ExtraVertexAttribute,
  VertexLayoutSchema,
} from "#/renderer/scene-input/index.ts";

import { GL_NULL } from "./gl-null.ts";

export {
  allocPostPair,
  buildCustomGlRt,
  deleteCustomGlRt,
  deleteOffscreenTarget,
  placeGlRt,
} from "./webgl2-fbo.ts";
export type { GlCustomRenderTarget, GlPostTargets, GlStoredRenderTarget } from "./webgl2-fbo.ts";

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
  return NOTHING;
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
  gl.vertexAttribPointer(spec.location, spec.size, gl.FLOAT, false, NOTHING, NOTHING);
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
    gl.vertexAttribIPointer(attr.location, attr.itemSize, elemType, NOTHING, NOTHING);
  } else {
    gl.vertexAttribPointer(
      attr.location,
      attr.itemSize,
      elemType,
      attr.normalized,
      NOTHING,
      NOTHING,
    );
  }
  if (attr.stepMode === "instance") {
    gl.vertexAttribDivisor(attr.location, attr.meshPerAttribute);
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
    const byteOff = Math.max(NOTHING, Math.trunc(range.start) * elemBytes);
    const byteLen = clampRangeByteLength(
      bytes.byteLength,
      byteOff,
      Math.trunc(range.count) * elemBytes,
    );
    if (byteLen > NOTHING) {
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
  if (spec.ranges.length === NO_ITEMS) {
    gl.bufferSubData(spec.target, NOTHING, spec.data);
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

const toUint32Data = (raw: BufferAttribute["array"]): Uint32Array => {
  if (raw instanceof Uint32Array) {
    return raw;
  }
  return Uint32Array.from(raw);
};

const rangesFor = (attr: BufferAttribute, size: number): readonly AttrUpdateRange[] => {
  if (attr.itemSize === size) {
    return readAttrUpdateRanges(attr);
  }
  return [];
};

const syncNamedBaseAttr = (
  gl: WebGL2RenderingContext,
  { tracked, size }: Readonly<{ tracked: TrackedGlBuf; size: number }>,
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
    data: floatComponents(attr, size),
    version: ver,
    ranges: rangesFor(attr, size),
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
  const { position, normal, uv } = entry.baseBuffers;
  const { attributes } = geometry;
  syncNamedBaseAttr(
    gl,
    { tracked: position, size: VEC3_SIZE },
    EffRecord.get(attributes, "position"),
  );
  syncNamedBaseAttr(gl, { tracked: normal, size: VEC3_SIZE }, EffRecord.get(attributes, "normal"));
  syncNamedBaseAttr(gl, { tracked: uv, size: VEC2_SIZE }, EffRecord.get(attributes, "uv"));
  syncIndexBaseBuffer(gl, entry, geometry.index);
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
    location: 0,
    size: 3,
    data: spec.data.positions,
    attr: Option.getOrUndefined(EffRecord.get(spec.geometry.attributes, "position")),
  });
  const normal = bindSingleBaseStream(gl, normBuf, {
    location: 1,
    size: 3,
    data: spec.data.normals,
    attr: Option.getOrUndefined(EffRecord.get(spec.geometry.attributes, "normal")),
  });
  const uv = bindSingleBaseStream(gl, uvBuf, {
    location: 2,
    size: 2,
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
