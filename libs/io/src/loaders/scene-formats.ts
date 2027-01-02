import {
  NOTHING,
  NO_ITEMS,
  STEP,
  TWICE,
  VEC2_SIZE,
  VEC3_SIZE,
  WHOLE,
  WORD_BYTES,
  W_OFFSET,
  X_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { bufferAttribute, bufferGeometry, withBounds } from "@effect-three/spatial/geometry";
import { Effect, Option, Predicate, Schema, String as EffString } from "effect";

import { GltfDocSchema, IoFormatError } from "#/types.ts";
import type { BufferGeometry, GltfDocument } from "#/types.ts";

import { fanTriangulate, splitAsciiWs } from "./parse-helpers.ts";

/** @hime5 effect-three.io.scene.glb-magic */
const GLB_MAGIC = 1_179_937_895;

/** @hime5 effect-three.io.scene.glb-version */
const GLB_VERSION = 2;

/** @hime5 effect-three.io.scene.glb-json-type */
const GLB_CHUNK_JSON = 1_313_821_514;

/** @hime5 effect-three.io.scene.glb-bin-type */
const GLB_CHUNK_BIN = 5_130_562;

/** @hime5 effect-three.io.scene.glb-header-bytes */
const GLB_HEADER_BYTES = 12;

/** @hime5 effect-three.io.scene.chunk-header-bytes */
const CHUNK_HEADER_BYTES = 8;

/** @hime5 effect-three.io.scene.gltf-ushort */
const GLTF_USHORT = 5123;

/** @hime5 effect-three.io.scene.gltf-uint */
const GLTF_UINT = 5125;

/** @hime5 effect-three.io.scene.base64-chars */
const BASE64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** @hime5 effect-three.io.scene.b64-six-bit */
const B64_STEP = 64;

/** @hime5 effect-three.io.scene.b64-byte */
const B64_BYTE = 256;

type GltfParsed = typeof GltfDocSchema.Type;

const decodeGltfDoc = Schema.decodeUnknownEffect(GltfDocSchema);

const b64Val = (ch: string): number =>
  Option.getOrElse(EffString.indexOf(ch)(BASE64_CHARS), () => NOTHING);

const decodeBase64Quad = (clean: string, idx: number): readonly number[] => {
  const c2 = EffString.slice(idx + Z_OFFSET, idx + W_OFFSET)(clean);
  const c3 = EffString.slice(idx + W_OFFSET, idx + WORD_BYTES)(clean);
  const bits =
    b64Val(EffString.slice(idx, idx + STEP)(clean)) * B64_STEP * B64_STEP * B64_STEP +
    b64Val(EffString.slice(idx + STEP, idx + Z_OFFSET)(clean)) * B64_STEP * B64_STEP +
    b64Val(c2) * B64_STEP +
    b64Val(c3);
  const bytes = [Math.floor(bits / (B64_BYTE * B64_BYTE)) % B64_BYTE];
  if (c2 !== "=") {
    bytes.push(Math.floor(bits / B64_BYTE) % B64_BYTE);
  }
  if (c3 !== "=") {
    bytes.push(bits % B64_BYTE);
  }
  return bytes;
};

const decodeBase64 = (text: string): Uint8Array => {
  const clean = EffString.trim(text);
  const out: number[] = [];
  for (let idx = 0; idx + W_OFFSET < clean.length; idx += WORD_BYTES) {
    out.push(...decodeBase64Quad(clean, idx));
  }
  return new Uint8Array(out);
};

const resolveGltfBuffer = (doc: GltfParsed, binOverride: Option.Option<Uint8Array>): Uint8Array => {
  if (Option.isSome(binOverride)) {
    return binOverride.value;
  }
  const first = doc.buffers[X_OFFSET];
  if (Predicate.isNotUndefined(first) && Predicate.isNotUndefined(first.uri)) {
    const marker = ";base64,";
    const pos = EffString.indexOf(marker)(first.uri);
    if (Option.isSome(pos)) {
      return decodeBase64(EffString.slice(pos.value + marker.length)(first.uri));
    }
  }
  return new Uint8Array(NOTHING);
};

const componentByteSize = (componentType: number): number => {
  if (componentType === GLTF_USHORT) {
    return VEC2_SIZE;
  }
  if (componentType === GLTF_UINT) {
    return WORD_BYTES;
  }
  return WHOLE;
};

/** @hime5 effect-three.io.scene.accessor-view */
interface AccessorViewInfo {
  readonly view: DataView;
  readonly count: number;
  readonly componentType: number;
  readonly byteStride: number;
}

const isValidViewSpan = (
  viewDef: Readonly<{ byteOffset?: number | undefined; byteLength: number }>,
  accOff: number,
  binLength: number,
): boolean => {
  const viewOff = viewDef.byteOffset ?? NOTHING;
  const viewEnd = viewOff + viewDef.byteLength;
  return (
    viewOff >= NOTHING &&
    viewDef.byteLength >= NO_ITEMS &&
    accOff >= NOTHING &&
    viewEnd <= binLength &&
    viewOff + accOff <= viewEnd
  );
};

const buildAccessorViewInfo = (
  bin: Uint8Array,
  acc: GltfParsed["accessors"][number],
  viewDef: GltfParsed["bufferViews"][number],
): Option.Option<AccessorViewInfo> => {
  const accOff = acc.byteOffset ?? NOTHING;
  if (!isValidViewSpan(viewDef, accOff, bin.byteLength)) {
    return Option.none();
  }
  const viewOff = viewDef.byteOffset ?? NOTHING;
  const start = viewOff + accOff;
  return Option.some({
    view: new DataView(bin.buffer, bin.byteOffset + start, viewOff + viewDef.byteLength - start),
    count: acc.count,
    componentType: acc.componentType,
    byteStride: viewDef.byteStride ?? NOTHING,
  });
};

const accessorDataView = (
  doc: GltfParsed,
  bin: Uint8Array,
  accIdx: number,
): Option.Option<AccessorViewInfo> => {
  const acc = doc.accessors[accIdx];
  if (Predicate.isUndefined(acc)) {
    return Option.none();
  }
  const viewDef = doc.bufferViews[acc.bufferView];
  if (Predicate.isUndefined(viewDef)) {
    return Option.none();
  }
  return buildAccessorViewInfo(bin, acc, viewDef);
};

const readIndexAt = (view: DataView, byteOff: number, componentType: number): number => {
  if (byteOff + componentByteSize(componentType) > view.byteLength) {
    return NOTHING;
  }
  if (componentType === GLTF_USHORT) {
    return view.getUint16(byteOff, true);
  }
  if (componentType === GLTF_UINT) {
    return view.getUint32(byteOff, true);
  }
  return view.getUint8(byteOff);
};

const readFloatAt = (view: DataView, byteOff: number): number => {
  if (byteOff + WORD_BYTES > view.byteLength) {
    return NOTHING;
  }
  return view.getFloat32(byteOff, true);
};

const strideOr = (byteStride: number, fallback: number): number => {
  if (byteStride > NOTHING) {
    return byteStride;
  }
  return fallback;
};

const mapAccessorElems = (
  doc: GltfParsed,
  bin: Uint8Array,
  spec: Readonly<{
    accIdx: number;
    defaultStride: (componentType: number) => number;
    readElem: (info: AccessorViewInfo, byteOff: number) => readonly number[];
  }>,
): readonly number[] => {
  const info = accessorDataView(doc, bin, spec.accIdx);
  if (Option.isNone(info)) {
    return [];
  }
  const stride = strideOr(info.value.byteStride, spec.defaultStride(info.value.componentType));
  const out: number[] = [];
  for (let elem = 0; elem < info.value.count; elem += STEP) {
    out.push(...spec.readElem(info.value, elem * stride));
  }
  return out;
};

const readFloatAccessor = (doc: GltfParsed, bin: Uint8Array, accIdx: number): readonly number[] =>
  mapAccessorElems(doc, bin, {
    accIdx,
    defaultStride: () => VEC3_SIZE * WORD_BYTES,
    readElem: (info, base) => [
      readFloatAt(info.view, base),
      readFloatAt(info.view, base + WORD_BYTES),
      readFloatAt(info.view, base + TWICE * WORD_BYTES),
    ],
  });

const readIndexAccessor = (doc: GltfParsed, bin: Uint8Array, accIdx: number): readonly number[] =>
  mapAccessorElems(doc, bin, {
    accIdx,
    defaultStride: componentByteSize,
    readElem: (info, base) => [readIndexAt(info.view, base, info.componentType)],
  });

const readOptionalFloats = (
  doc: GltfParsed,
  bin: Uint8Array,
  accIdx: number | undefined,
): readonly number[] => {
  if (Predicate.isNotUndefined(accIdx)) {
    return readFloatAccessor(doc, bin, accIdx);
  }
  return [];
};

const readOptionalIndices = (
  doc: GltfParsed,
  bin: Uint8Array,
  accIdx: number | undefined,
): readonly number[] => {
  if (Predicate.isNotUndefined(accIdx)) {
    return readIndexAccessor(doc, bin, accIdx);
  }
  return [];
};

const extractGltfMesh = (
  doc: GltfParsed,
  bin: Uint8Array,
  mesh: GltfParsed["meshes"][number],
): GltfDocument["meshes"][number] => {
  const prim = mesh.primitives[X_OFFSET];
  if (Predicate.isUndefined(prim)) {
    return { name: mesh.name ?? "", positions: [], normals: [], indices: [] };
  }
  return {
    name: mesh.name ?? "",
    positions: readFloatAccessor(doc, bin, prim.attributes.POSITION),
    normals: readOptionalFloats(doc, bin, prim.attributes.NORMAL),
    indices: readOptionalIndices(doc, bin, prim.indices),
  };
};

const toGltfDocument = (doc: GltfParsed, binOverride: Option.Option<Uint8Array>): GltfDocument => {
  const bin = resolveGltfBuffer(doc, binOverride);
  const meshes: GltfDocument["meshes"][number][] = [];
  for (const mesh of doc.meshes) {
    meshes.push(extractGltfMesh(doc, bin, mesh));
  }
  return {
    asset: { version: doc.asset.version, generator: doc.asset.generator ?? "" },
    meshes,
  };
};

export const parseGltfJson = (jsonText: string): Effect.Effect<GltfDocument, IoFormatError> =>
  decodeGltfDoc(jsonText).pipe(
    Effect.mapBoth({
      onFailure: (cause) => IoFormatError.make({ format: "gltf", reason: String(cause) }),
      onSuccess: (doc) => toGltfDocument(doc, Option.none()),
    }),
  );

const readGlbBinChunk = (bytes: Uint8Array, offset: number): Option.Option<Uint8Array> => {
  if (offset + CHUNK_HEADER_BYTES > bytes.byteLength) {
    return Option.none();
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const len = view.getUint32(offset, true);
  const chunkType = view.getUint32(offset + WORD_BYTES, true);
  const start = offset + CHUNK_HEADER_BYTES;
  if (chunkType !== GLB_CHUNK_BIN || start + len > bytes.byteLength) {
    return Option.none();
  }
  return Option.some(bytes.slice(start, start + len));
};

const validateGlbJsonChunk = (
  bytes: Uint8Array,
  view: DataView,
): Effect.Effect<Readonly<{ jsonStart: number; jsonLen: number }>, IoFormatError> => {
  const jsonLen = view.getUint32(GLB_HEADER_BYTES, true);
  const jsonType = view.getUint32(GLB_HEADER_BYTES + WORD_BYTES, true);
  const jsonStart = GLB_HEADER_BYTES + CHUNK_HEADER_BYTES;
  if (jsonType !== GLB_CHUNK_JSON || jsonStart + jsonLen > bytes.byteLength) {
    return Effect.fail(IoFormatError.make({ format: "glb", reason: "Invalid GLB JSON chunk" }));
  }
  return Effect.succeed({ jsonStart, jsonLen });
};

const validateGlbHeader = (
  bytes: Uint8Array,
): Effect.Effect<Readonly<{ jsonStart: number; jsonLen: number }>, IoFormatError> => {
  if (bytes.byteLength < GLB_HEADER_BYTES + CHUNK_HEADER_BYTES) {
    return Effect.fail(
      IoFormatError.make({ format: "glb", reason: "Buffer shorter than GLB header" }),
    );
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    view.getUint32(NOTHING, true) !== GLB_MAGIC ||
    view.getUint32(WORD_BYTES, true) !== GLB_VERSION
  ) {
    return Effect.fail(
      IoFormatError.make({ format: "glb", reason: "Invalid GLB magic or version" }),
    );
  }
  return validateGlbJsonChunk(bytes, view);
};

export const parseGlbBinary = Effect.fn(function* parseGlbBinary(
  bytes: Uint8Array,
): Effect.fn.Return<GltfDocument, IoFormatError> {
  const hdr = yield* validateGlbHeader(bytes);
  const jsonText = new TextDecoder().decode(
    bytes.slice(hdr.jsonStart, hdr.jsonStart + hdr.jsonLen),
  );
  const doc = yield* decodeGltfDoc(jsonText).pipe(
    Effect.mapError((cause) => IoFormatError.make({ format: "glb", reason: String(cause) })),
  );
  return toGltfDocument(doc, readGlbBinChunk(bytes, hdr.jsonStart + hdr.jsonLen));
});

const parseCommaNumbers = (raw: string): readonly number[] => {
  const out: number[] = [];
  for (const part of EffString.split(",")(raw)) {
    const trimmed = EffString.trim(part);
    if (trimmed.length > NO_ITEMS && Number.isFinite(Number(trimmed))) {
      out.push(Number(trimmed));
    }
  }
  return out;
};

const sliceBetween = (
  text: string,
  startMarker: string,
  endMarker: string,
): Option.Option<string> =>
  Option.flatMap(EffString.indexOf(startMarker)(text), (startIdx) => {
    const afterStart = EffString.slice(startIdx + startMarker.length)(text);
    return Option.map(EffString.indexOf(endMarker)(afterStart), (endIdx) =>
      EffString.slice(NOTHING, endIdx)(afterStart),
    );
  });

const extractNumberList = (block: string, label: string): readonly number[] => {
  const labelOpt = EffString.indexOf(`${label}:`)(block);
  if (Option.isNone(labelOpt)) {
    return [];
  }
  const tail = EffString.slice(labelOpt.value)(block);
  const blockOpt = sliceBetween(tail, "a:", "}");
  if (Option.isSome(blockOpt)) {
    return parseCommaNumbers(blockOpt.value);
  }
  return Option.match(EffString.indexOf("a:")(tail), {
    onNone: () => [],
    onSome: (arrIdx) => parseCommaNumbers(EffString.slice(arrIdx + Z_OFFSET)(tail)),
  });
};

const buildIndexedMesh = (
  positions: readonly number[],
  indices: readonly number[],
): BufferGeometry => {
  const posAttr = bufferAttribute(new Float32Array(positions), VEC3_SIZE);
  let idxOpt: Option.Option<ReturnType<typeof bufferAttribute>> = Option.none();
  if (indices.length > NO_ITEMS) {
    idxOpt = Option.some(bufferAttribute(new Uint32Array(indices), WHOLE));
  }
  return withBounds(bufferGeometry({ position: posAttr }, { index: idxOpt }));
};

export const parseFbxAscii = (text: string): BufferGeometry => {
  const verts = extractNumberList(text, "Vertices");
  const polyIdx = extractNumberList(text, "PolygonVertexIndex");
  const indices: number[] = [];
  let ring: number[] = [];
  for (const raw of polyIdx) {
    if (raw < NOTHING) {
      indices.push(...fanTriangulate([...ring, -raw - STEP]));
      ring = [];
    } else {
      ring.push(raw);
    }
  }
  return buildIndexedMesh(verts, indices);
};

const extractTagBody = (xml: string, tagName: string): string => {
  const afterOpenOpt = Option.map(EffString.indexOf(`<${tagName}`)(xml), (idx) =>
    EffString.slice(idx)(xml),
  );
  if (Option.isNone(afterOpenOpt)) {
    return "";
  }
  const bodyOpt = sliceBetween(afterOpenOpt.value, ">", `</${tagName}>`);
  if (Option.isNone(bodyOpt)) {
    return "";
  }
  return EffString.trim(bodyOpt.value);
};

const parseWhitespaceNumbers = (raw: string): readonly number[] => {
  const out: number[] = [];
  for (const part of splitAsciiWs(raw)) {
    const val = Number(part);
    if (Number.isFinite(val)) {
      out.push(val);
    }
  }
  return out;
};

const updateStrideFromChunk = (
  acc: Readonly<{ maxOffset: number; vertexOffset: number }>,
  chunk: string,
): Readonly<{ maxOffset: number; vertexOffset: number }> => {
  const offOpt = sliceBetween(chunk, 'offset="', '"');
  if (Option.isNone(offOpt)) {
    return acc;
  }
  const off = Math.max(NOTHING, Math.trunc(Number(offOpt.value)));
  let nextVert = acc.vertexOffset;
  if (EffString.includes('semantic="VERTEX"')(chunk)) {
    nextVert = off;
  }
  return { maxOffset: Math.max(acc.maxOffset, off), vertexOffset: nextVert };
};

const findColladaStride = (xml: string): Readonly<{ stride: number; vertexOffset: number }> => {
  const inputTags = EffString.split("<input")(xml);
  let acc = { maxOffset: 0, vertexOffset: 0 };
  for (let idx = 1; idx < inputTags.length; idx += STEP) {
    acc = updateStrideFromChunk(acc, inputTags[idx] ?? "");
  }
  return { stride: acc.maxOffset + STEP, vertexOffset: acc.vertexOffset };
};

const readColladaRing = (
  rawIdx: readonly number[],
  cursor: number,
  meta: Readonly<{ count: number; stride: number; vertexOffset: number }>,
): readonly number[] => {
  const ring: number[] = [];
  for (let item = 0; item < meta.count; item += STEP) {
    ring.push(rawIdx[(cursor + item) * meta.stride + meta.vertexOffset] ?? NOTHING);
  }
  return fanTriangulate(ring);
};

const readStridedIndices = (
  rawIdx: readonly number[],
  stride: number,
  vertexOffset: number,
): readonly number[] => {
  const out: number[] = [];
  for (let idx = vertexOffset; idx < rawIdx.length; idx += stride) {
    out.push(rawIdx[idx] ?? NOTHING);
  }
  return out;
};

const readVcountIndices = (
  rawIdx: readonly number[],
  vcounts: readonly number[],
  layout: Readonly<{ stride: number; vertexOffset: number }>,
): readonly number[] => {
  const out: number[] = [];
  let cursor = 0;
  for (const count of vcounts) {
    out.push(...readColladaRing(rawIdx, cursor, { count, ...layout }));
    cursor += count;
  }
  return out;
};

const extractColladaIndices = (xml: string): readonly number[] => {
  const rawIdx = parseWhitespaceNumbers(extractTagBody(xml, "p"));
  const vcounts = parseWhitespaceNumbers(extractTagBody(xml, "vcount"));
  const layout = findColladaStride(xml);
  if (vcounts.length === NO_ITEMS) {
    return readStridedIndices(rawIdx, layout.stride, layout.vertexOffset);
  }
  return readVcountIndices(rawIdx, vcounts, layout);
};

export const parseColladaXml = (xml: string): BufferGeometry =>
  buildIndexedMesh(
    parseWhitespaceNumbers(extractTagBody(xml, "float_array")),
    extractColladaIndices(xml),
  );
