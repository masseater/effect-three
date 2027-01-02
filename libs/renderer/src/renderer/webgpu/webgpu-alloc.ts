import {
  BOX_CORNERS,
  LONE_ITEM,
  NOTHING,
  NO_ITEMS,
  VEC4_SIZE,
  WHOLE,
  X_OFFSET,
} from "@effect-three/numbers";
import { Option } from "effect";

import type { BufferAttribute, BufferGeometry } from "#/renderer/contract.ts";
import { combineFlags } from "#/renderer/flag-bits.ts";
import { extractGeometryData } from "#/renderer/scene-collect/index.ts";
import type {
  AttrUpdateRange,
  ExtraVertexAttribute,
  VertexLayoutSchema,
  WebGpuBufferLike,
  WebGpuDeviceLike,
} from "#/renderer/scene-input/index.ts";
import {
  bytesPerElementOfView,
  extractVertexLayoutSchema,
  forEachSyncedExtra,
} from "#/renderer/scene-input/index.ts";

import {
  GPU_BUF_COPY_DST,
  GPU_BUF_INDEX,
  GPU_BUF_UNIFORM,
  GPU_BUF_VERTEX,
  GPU_VERTEX_STRIDE_BYTES,
  alignBufferSize,
  interleaveVertexData,
} from "./webgpu-pack.ts";
import {
  readOptionalAttrVersion,
  readOptionalUpdateRanges,
  uploadSingleGpuRange,
} from "./webgpu-ranges.ts";

export { alignBufferSize } from "./webgpu-pack.ts";

/** @hime5 effect-three.renderer.webgpu-alloc.extra-buf */
export interface TrackedGpuExtraBuf {
  readonly getBuffer: () => WebGpuBufferLike;
  readonly getCapacity: () => number;
  readonly setBuffer: (buf: WebGpuBufferLike, capacity: number) => void;
  readonly getVersion: () => number;
  readonly setVersion: (ver: number) => void;
}

/** @hime5 effect-three.renderer.webgpu-alloc.buf-replacer */
export type BufferReplaceCallback = (oldBuf: WebGpuBufferLike, nextBuf: WebGpuBufferLike) => void;

/** @hime5 effect-three.renderer.webgpu-alloc.geom-buffers */
export interface GpuGeomBuffers {
  readonly getVertexBuffer: () => WebGpuBufferLike;
  readonly getIndexBuffer: () => WebGpuBufferLike;
  readonly getIndexCount: () => number;
  readonly schema: VertexLayoutSchema;
  readonly extraBuffers: readonly TrackedGpuExtraBuf[];
  readonly sync: (geometry: BufferGeometry, onReplace: BufferReplaceCallback) => void;
}

/** @hime5 effect-three.renderer.webgpu-alloc.base-state */
interface BaseGeomAccess {
  readonly getVert: () => WebGpuBufferLike;
  readonly getVertCap: () => number;
  readonly setVert: (buf: WebGpuBufferLike, cap: number) => void;
  readonly getIdx: () => WebGpuBufferLike;
  readonly getIdxCap: () => number;
  readonly setIdx: (buf: WebGpuBufferLike, cap: number, count: number) => void;
  readonly getVers: () => Readonly<{ pos: number; norm: number; uv: number; idx: number }>;
  readonly setVertVers: (pos: number, norm: number, uv: number) => void;
  readonly setIdxVer: (idx: number) => void;
}

const makeTrackedGpuExtra = (
  initialBuf: WebGpuBufferLike,
  initialCap: number,
  initialVer: number,
): TrackedGpuExtraBuf => {
  let buf = initialBuf;
  let cap = initialCap;
  let ver = initialVer;
  return {
    getBuffer: (): WebGpuBufferLike => buf,
    getCapacity: (): number => cap,
    setBuffer: (nextBuf, nextCap): void => {
      buf = nextBuf;
      cap = nextCap;
    },
    getVersion: (): number => ver,
    setVersion: (next): void => {
      ver = next;
    },
  };
};

export const writeGpuBuffer = (
  device: WebGpuDeviceLike,
  buffer: WebGpuBufferLike,
  data: ArrayBufferView,
): void => {
  if (data.byteLength % VEC4_SIZE === NOTHING) {
    device.queue.writeBuffer(buffer, NOTHING, data.buffer, data.byteOffset, data.byteLength);
    return;
  }
  const padded = new Uint8Array(alignBufferSize(data.byteLength));
  padded.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  device.queue.writeBuffer(buffer, NOTHING, padded.buffer, NOTHING, padded.byteLength);
};

const allocUniformBuffer = (device: WebGpuDeviceLike, byteLength: number): WebGpuBufferLike =>
  device.createBuffer({
    size: alignBufferSize(byteLength),
    usage: combineFlags([GPU_BUF_UNIFORM, GPU_BUF_COPY_DST]),
  });

const allocVertexGpuBuffer = (device: WebGpuDeviceLike, byteLength: number): WebGpuBufferLike =>
  device.createBuffer({
    size: alignBufferSize(byteLength),
    usage: combineFlags([GPU_BUF_VERTEX, GPU_BUF_COPY_DST]),
  });

const allocIndexGpuBuffer = (device: WebGpuDeviceLike, byteLength: number): WebGpuBufferLike =>
  device.createBuffer({
    size: alignBufferSize(byteLength),
    usage: combineFlags([GPU_BUF_INDEX, GPU_BUF_COPY_DST]),
  });

/** @hime5 effect-three.renderer.webgpu-alloc.pool-buf-kind */
export type GpuPoolBufferKind = "uniform" | "instance";

export const allocSizedBufByKind = (
  device: WebGpuDeviceLike,
  kind: GpuPoolBufferKind,
  needed: number,
): WebGpuBufferLike => {
  if (kind === "uniform") {
    return allocUniformBuffer(device, needed);
  }
  return allocVertexGpuBuffer(device, needed);
};

const growTrackedExtra = (
  device: WebGpuDeviceLike,
  tracked: TrackedGpuExtraBuf,
  spec: Readonly<{ attr: ExtraVertexAttribute; needed: number; onReplace: BufferReplaceCallback }>,
): void => {
  const next = allocVertexGpuBuffer(device, spec.needed);
  spec.onReplace(tracked.getBuffer(), next);
  tracked.setBuffer(next, spec.needed);
  writeGpuBuffer(device, next, spec.attr.array);
};

const writeExtraRangesOrFull = (
  device: WebGpuDeviceLike,
  buffer: WebGpuBufferLike,
  attr: ExtraVertexAttribute,
): void => {
  if (attr.updateRanges.length === NO_ITEMS) {
    writeGpuBuffer(device, buffer, attr.array);
    return;
  }
  const elemBytes = bytesPerElementOfView(attr.array);
  for (const range of attr.updateRanges) {
    uploadSingleGpuRange(device, buffer, { view: attr.array, elemBytes, range });
  }
};

const syncExtraAttributeRanges = (
  device: WebGpuDeviceLike,
  tracked: TrackedGpuExtraBuf,
  spec: Readonly<{ attr: ExtraVertexAttribute; onReplace: BufferReplaceCallback }>,
): void => {
  if (spec.attr.version === tracked.getVersion()) {
    return;
  }
  tracked.setVersion(spec.attr.version);
  const needed = alignBufferSize(spec.attr.array.byteLength);
  if (needed > tracked.getCapacity()) {
    growTrackedExtra(device, tracked, { attr: spec.attr, needed, onReplace: spec.onReplace });
    return;
  }
  writeExtraRangesOrFull(device, tracked.getBuffer(), spec.attr);
};

const readIndexVersion = (geometry: BufferGeometry): number => {
  if (Option.isSome(geometry.index)) {
    return readOptionalAttrVersion(geometry.index.value);
  }
  return NOTHING;
};

const writeInterleavedRanges = (
  device: WebGpuDeviceLike,
  buffer: WebGpuBufferLike,
  spec: Readonly<{
    interleaved: Float32Array;
    itemSize: number;
    ranges: readonly AttrUpdateRange[];
  }>,
): void => {
  const vertCount = Math.floor(spec.interleaved.length / BOX_CORNERS);
  for (const range of spec.ranges) {
    const vStart = Math.max(NOTHING, Math.floor(Math.trunc(range.start) / spec.itemSize));
    const vEnd = Math.min(
      vertCount,
      Math.ceil((Math.trunc(range.start) + Math.trunc(range.count)) / spec.itemSize),
    );
    if (vEnd > vStart) {
      const slice = spec.interleaved.subarray(vStart * BOX_CORNERS, vEnd * BOX_CORNERS);
      device.queue.writeBuffer(
        buffer,
        vStart * GPU_VERTEX_STRIDE_BYTES,
        slice.buffer,
        slice.byteOffset,
        slice.byteLength,
      );
    }
  }
};

const changedBaseName = (
  flags: Readonly<{ pos: boolean; norm: boolean; uv: boolean }>,
): Option.Option<string> => {
  const entries: readonly (readonly [boolean, string])[] = [
    [flags.pos, "position"],
    [flags.norm, "normal"],
    [flags.uv, "uv"],
  ];
  const changed: string[] = [];
  for (const [dirty, name] of entries) {
    if (dirty) {
      changed.push(name);
    }
  }
  if (changed.length === LONE_ITEM) {
    return Option.fromUndefinedOr(changed[X_OFFSET]);
  }
  return Option.none();
};

const findSingleChangedBaseAttr = (
  geometry: BufferGeometry,
  flags: Readonly<{ pos: boolean; norm: boolean; uv: boolean }>,
): Option.Option<BufferAttribute> =>
  changedBaseName(flags).pipe(
    Option.flatMap((name) => Option.fromUndefinedOr(geometry.attributes[name])),
  );

const writeBaseRangesOrFull = (
  device: WebGpuDeviceLike,
  buffer: WebGpuBufferLike,
  spec: Readonly<{
    geometry: BufferGeometry;
    interleaved: Float32Array;
    flags: Readonly<{ pos: boolean; norm: boolean; uv: boolean }>;
  }>,
): void => {
  const single = findSingleChangedBaseAttr(spec.geometry, spec.flags);
  if (Option.isSome(single)) {
    const ranges = readOptionalUpdateRanges(single.value);
    if (ranges.length > NO_ITEMS) {
      writeInterleavedRanges(device, buffer, {
        interleaved: spec.interleaved,
        itemSize: Math.max(WHOLE, Math.trunc(single.value.itemSize)),
        ranges,
      });
      return;
    }
  }
  writeGpuBuffer(device, buffer, spec.interleaved);
};

const growOrWriteBaseVerts = (
  device: WebGpuDeviceLike,
  state: BaseGeomAccess,
  spec: Readonly<{
    geometry: BufferGeometry;
    flags: Readonly<{ pos: boolean; norm: boolean; uv: boolean }>;
    onReplace: BufferReplaceCallback;
  }>,
): void => {
  const interleaved = interleaveVertexData(extractGeometryData(spec.geometry));
  const needed = alignBufferSize(interleaved.byteLength);
  if (needed > state.getVertCap()) {
    const next = allocVertexGpuBuffer(device, needed);
    spec.onReplace(state.getVert(), next);
    state.setVert(next, needed);
    writeGpuBuffer(device, next, interleaved);
    return;
  }
  writeBaseRangesOrFull(device, state.getVert(), {
    geometry: spec.geometry,
    interleaved,
    flags: spec.flags,
  });
};

const syncBaseVerts = (
  device: WebGpuDeviceLike,
  state: BaseGeomAccess,
  spec: Readonly<{ geometry: BufferGeometry; onReplace: BufferReplaceCallback }>,
): void => {
  const vers = state.getVers();
  const posVer = readOptionalAttrVersion(spec.geometry.attributes["position"]);
  const normVer = readOptionalAttrVersion(spec.geometry.attributes["normal"]);
  const uvVer = readOptionalAttrVersion(spec.geometry.attributes["uv"]);
  const flags = { pos: posVer !== vers.pos, norm: normVer !== vers.norm, uv: uvVer !== vers.uv };
  if (!flags.pos && !flags.norm && !flags.uv) {
    return;
  }
  state.setVertVers(posVer, normVer, uvVer);
  growOrWriteBaseVerts(device, state, {
    geometry: spec.geometry,
    flags,
    onReplace: spec.onReplace,
  });
};

const writeIndexRangesOrFull = (
  device: WebGpuDeviceLike,
  buffer: WebGpuBufferLike,
  spec: Readonly<{ indices: Uint32Array; idxAttr: BufferAttribute }>,
): void => {
  const ranges = readOptionalUpdateRanges(spec.idxAttr);
  if (ranges.length > NO_ITEMS) {
    for (const range of ranges) {
      uploadSingleGpuRange(device, buffer, { view: spec.indices, elemBytes: 4, range });
    }
    return;
  }
  writeGpuBuffer(device, buffer, spec.indices);
};

const growOrWriteBaseIndices = (
  device: WebGpuDeviceLike,
  state: BaseGeomAccess,
  spec: Readonly<{
    geometry: BufferGeometry;
    idxAttr: BufferAttribute;
    onReplace: BufferReplaceCallback;
  }>,
): void => {
  const data = extractGeometryData(spec.geometry);
  const needed = alignBufferSize(data.indices.byteLength);
  if (needed > state.getIdxCap()) {
    const next = allocIndexGpuBuffer(device, needed);
    spec.onReplace(state.getIdx(), next);
    state.setIdx(next, needed, data.indexCount);
    writeGpuBuffer(device, next, data.indices);
    return;
  }
  state.setIdx(state.getIdx(), state.getIdxCap(), data.indexCount);
  writeIndexRangesOrFull(device, state.getIdx(), { indices: data.indices, idxAttr: spec.idxAttr });
};

const syncBaseIndices = (
  device: WebGpuDeviceLike,
  state: BaseGeomAccess,
  spec: Readonly<{ geometry: BufferGeometry; onReplace: BufferReplaceCallback }>,
): void => {
  if (Option.isNone(spec.geometry.index)) {
    return;
  }
  const idxAttr = spec.geometry.index.value;
  const idxVer = readOptionalAttrVersion(idxAttr);
  if (idxVer === state.getVers().idx) {
    return;
  }
  state.setIdxVer(idxVer);
  growOrWriteBaseIndices(device, state, {
    geometry: spec.geometry,
    idxAttr,
    onReplace: spec.onReplace,
  });
};

const uploadExtraGpuAttrs = (
  device: WebGpuDeviceLike,
  extras: readonly ExtraVertexAttribute[],
): Readonly<{ buffers: readonly WebGpuBufferLike[]; tracked: readonly TrackedGpuExtraBuf[] }> => {
  const buffers: WebGpuBufferLike[] = [];
  const tracked: TrackedGpuExtraBuf[] = [];
  for (const attr of extras) {
    const cap = alignBufferSize(attr.array.byteLength);
    const buf = allocVertexGpuBuffer(device, cap);
    writeGpuBuffer(device, buf, attr.array);
    buffers.push(buf);
    tracked.push(makeTrackedGpuExtra(buf, cap, attr.version));
  }
  return { buffers, tracked };
};

const makeBaseGeomState = (
  init: Readonly<{
    vertBuf: WebGpuBufferLike;
    vertCap: number;
    idxBuf: WebGpuBufferLike;
    idxCap: number;
    indexCount: number;
    geometry: BufferGeometry;
  }>,
): BaseGeomAccess & Readonly<{ getCount: () => number }> => {
  let { vertBuf, vertCap, idxBuf, idxCap, indexCount } = init;
  let posVer = readOptionalAttrVersion(init.geometry.attributes["position"]);
  let normVer = readOptionalAttrVersion(init.geometry.attributes["normal"]);
  let uvVer = readOptionalAttrVersion(init.geometry.attributes["uv"]);
  let idxVer = readIndexVersion(init.geometry);
  return {
    getVert: (): WebGpuBufferLike => vertBuf,
    getVertCap: (): number => vertCap,
    setVert: (buf, cap): void => {
      vertBuf = buf;
      vertCap = cap;
    },
    getIdx: (): WebGpuBufferLike => idxBuf,
    getIdxCap: (): number => idxCap,
    getCount: (): number => indexCount,
    setIdx: (buf, cap, count): void => {
      idxBuf = buf;
      idxCap = cap;
      indexCount = count;
    },
    getVers: () => ({ pos: posVer, norm: normVer, uv: uvVer, idx: idxVer }),
    setVertVers: (pos, norm, uv): void => {
      posVer = pos;
      normVer = norm;
      uvVer = uv;
    },
    setIdxVer: (idx): void => {
      idxVer = idx;
    },
  };
};

const createInitialGeomBuffers = (
  device: WebGpuDeviceLike,
  geometry: BufferGeometry,
): Readonly<{
  vertBuf: WebGpuBufferLike;
  vertCap: number;
  idxBuf: WebGpuBufferLike;
  idxCap: number;
  indexCount: number;
  schema: VertexLayoutSchema;
}> => {
  const data = extractGeometryData(geometry);
  const interleaved = interleaveVertexData(data);
  const vertCap = alignBufferSize(interleaved.byteLength);
  const idxCap = alignBufferSize(data.indices.byteLength);
  const vertBuf = allocVertexGpuBuffer(device, vertCap);
  const idxBuf = allocIndexGpuBuffer(device, idxCap);
  writeGpuBuffer(device, vertBuf, interleaved);
  writeGpuBuffer(device, idxBuf, data.indices);
  return {
    vertBuf,
    vertCap,
    idxBuf,
    idxCap,
    indexCount: data.indexCount,
    schema: extractVertexLayoutSchema(geometry),
  };
};

export const uploadGpuGeometry = (
  device: WebGpuDeviceLike,
  geometry: BufferGeometry,
): Readonly<{ entry: GpuGeomBuffers; buffers: readonly WebGpuBufferLike[] }> => {
  const init = createInitialGeomBuffers(device, geometry);
  const extra = uploadExtraGpuAttrs(device, init.schema.extras);
  const base = makeBaseGeomState({ ...init, geometry });
  return {
    entry: {
      getVertexBuffer: base.getVert,
      getIndexBuffer: base.getIdx,
      getIndexCount: base.getCount,
      schema: init.schema,
      extraBuffers: extra.tracked,
      sync: (nextGeom, onReplace): void => {
        syncBaseVerts(device, base, { geometry: nextGeom, onReplace });
        syncBaseIndices(device, base, { geometry: nextGeom, onReplace });
        forEachSyncedExtra(nextGeom, extra.tracked, (tracked, attr) => {
          syncExtraAttributeRanges(device, tracked, { attr, onReplace });
        });
      },
    },
    buffers: [init.vertBuf, init.idxBuf, ...extra.buffers],
  };
};
