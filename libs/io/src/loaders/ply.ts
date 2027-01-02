import {
  NOTHING,
  STEP,
  TWICE,
  VEC2_SIZE,
  WHOLE,
  WORD_BYTES,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Option, Predicate, String as EffString } from "effect";

import type { BufferGeometry } from "#/types.ts";

import { fanTriangulate, splitInlineTokens as splitTokens, toNum } from "./parse-helpers.ts";

/** @hime5 effect-three.io.ply.short-bytes */
const SHORT_BYTES = 2;

/** @hime5 effect-three.io.ply.lf-byte */
const LF_BYTE = 10;

/** @hime5 effect-three.io.ply.cr-byte */
const CR_BYTE = 13;

/** @hime5 effect-three.io.ply.elem-kind */
type PlyElementKind = "none" | "vertex" | "face";

/** @hime5 effect-three.io.ply.prop */
interface PlyProp {
  readonly name: string;
  readonly byteSize: number;
  readonly offset: number;
  readonly kind: string;
}

/** @hime5 effect-three.io.ply.header */
interface PlyHeader {
  readonly isBinary: boolean;
  readonly littleEndian: boolean;
  readonly vertCount: number;
  readonly faceCount: number;
  readonly vertStride: number;
  readonly vertProps: readonly PlyProp[];
  readonly faceCountBytes: number;
  readonly faceCountKind: string;
  readonly faceIndexBytes: number;
  readonly faceIndexKind: string;
  readonly bodyStart: number;
}

/** @hime5 effect-three.io.ply.type-size */
const PLY_TYPE_BYTES: ReadonlyMap<string, number> = new Map<string, number>([
  ["char", WHOLE],
  ["uchar", WHOLE],
  ["int8", WHOLE],
  ["uint8", WHOLE],
  ["short", SHORT_BYTES],
  ["ushort", SHORT_BYTES],
  ["int16", SHORT_BYTES],
  ["uint16", SHORT_BYTES],
  ["int", WORD_BYTES],
  ["uint", WORD_BYTES],
  ["int32", WORD_BYTES],
  ["uint32", WORD_BYTES],
  ["float", WORD_BYTES],
  ["float32", WORD_BYTES],
  ["double", TWICE * WORD_BYTES],
  ["float64", TWICE * WORD_BYTES],
]);

const matchesAt = (bytes: Uint8Array, marker: Uint8Array, start: number): boolean => {
  for (let pos = 0; pos < marker.length; pos += STEP) {
    if (bytes[start + pos] !== marker[pos]) {
      return false;
    }
  }
  return true;
};

const skipLineBreak = (bytes: Uint8Array, pos: number): number => {
  let next = pos;
  if (bytes[next] === CR_BYTE) {
    next += STEP;
  }
  if (bytes[next] === LF_BYTE) {
    next += STEP;
  }
  return next;
};

const findEndHeaderByteOffset = (
  bytes: Uint8Array,
): Readonly<{ headerEnd: number; bodyStart: number }> => {
  const marker = new TextEncoder().encode("end_header");
  for (let idx = 0; idx + marker.length <= bytes.byteLength; idx += STEP) {
    if (matchesAt(bytes, marker, idx)) {
      return { headerEnd: idx, bodyStart: skipLineBreak(bytes, idx + marker.length) };
    }
  }
  return { headerEnd: bytes.byteLength, bodyStart: bytes.byteLength };
};

/** @hime5 effect-three.io.ply.scan-state */
interface PlyScanState {
  readonly meta: PlyHeader;
  readonly section: PlyElementKind;
}

const applyPlyElement = (state: PlyScanState, tokens: readonly string[]): PlyScanState => {
  if (tokens[Y_OFFSET] === "vertex") {
    return {
      section: "vertex",
      meta: { ...state.meta, vertCount: Math.trunc(toNum(tokens[Z_OFFSET])) },
    };
  }
  if (tokens[Y_OFFSET] === "face") {
    return {
      section: "face",
      meta: { ...state.meta, faceCount: Math.trunc(toNum(tokens[Z_OFFSET])) },
    };
  }
  return { ...state, section: "none" };
};

const addVertexProp = (state: PlyScanState, tokens: readonly string[]): PlyScanState => {
  const kind = tokens[Y_OFFSET] ?? "float";
  const byteSize = PLY_TYPE_BYTES.get(kind) ?? WORD_BYTES;
  const prop: PlyProp = {
    name: tokens[Z_OFFSET] ?? "",
    byteSize,
    offset: state.meta.vertStride,
    kind,
  };
  return {
    ...state,
    meta: {
      ...state.meta,
      vertStride: state.meta.vertStride + byteSize,
      vertProps: [...state.meta.vertProps, prop],
    },
  };
};

const applyPlyProperty = (state: PlyScanState, tokens: readonly string[]): PlyScanState => {
  if (state.section === "vertex" && tokens[Y_OFFSET] !== "list") {
    return addVertexProp(state, tokens);
  }
  if (state.section === "face" && tokens[Y_OFFSET] === "list") {
    const faceCountKind = tokens[Z_OFFSET] ?? "uchar";
    const faceIndexKind = tokens[W_OFFSET] ?? "int";
    return {
      ...state,
      meta: {
        ...state.meta,
        faceCountBytes: PLY_TYPE_BYTES.get(faceCountKind) ?? WHOLE,
        faceCountKind,
        faceIndexBytes: PLY_TYPE_BYTES.get(faceIndexKind) ?? WORD_BYTES,
        faceIndexKind,
      },
    };
  }
  return state;
};

const applyPlyFormat = (state: PlyScanState, fmt: string): PlyScanState => ({
  ...state,
  meta: {
    ...state.meta,
    isBinary: fmt === "binary_little_endian" || fmt === "binary_big_endian",
    littleEndian: fmt !== "binary_big_endian",
  },
});

const stepPlyHeaderLine = (state: PlyScanState, rawLine: string): PlyScanState => {
  const tokens = splitTokens(rawLine);
  const tag = tokens[X_OFFSET] ?? "";
  if (tag === "format") {
    return applyPlyFormat(state, tokens[Y_OFFSET] ?? "");
  }
  if (tag === "element") {
    return applyPlyElement(state, tokens);
  }
  if (tag === "property") {
    return applyPlyProperty(state, tokens);
  }
  return state;
};

const parsePlyHeaderText = (header: string, bodyStart: number): PlyHeader => {
  let state: PlyScanState = {
    section: "none",
    meta: {
      isBinary: false,
      littleEndian: true,
      vertCount: 0,
      faceCount: 0,
      vertStride: 0,
      vertProps: [],
      faceCountBytes: 1,
      faceCountKind: "uchar",
      faceIndexBytes: WORD_BYTES,
      faceIndexKind: "int",
      bodyStart,
    },
  };
  for (const rawLine of EffString.split("\n")(header)) {
    state = stepPlyHeaderLine(state, rawLine);
  }
  return state.meta;
};

const findPropIndex = (props: readonly PlyProp[], name: string): number => {
  for (let idx = 0; idx < props.length; idx += STEP) {
    const item = props[idx];
    if (Predicate.isNotUndefined(item) && item.name === name) {
      return idx;
    }
  }
  return -WHOLE;
};

const readPropSlots = (
  props: readonly PlyProp[],
): Readonly<{
  pos: readonly [number, number, number];
  norm: Option.Option<readonly [number, number, number]>;
}> => {
  const inx = findPropIndex(props, "nx");
  const iny = findPropIndex(props, "ny");
  const inz = findPropIndex(props, "nz");
  const pos: readonly [number, number, number] = [
    findPropIndex(props, "x"),
    findPropIndex(props, "y"),
    findPropIndex(props, "z"),
  ];
  if (inx >= NOTHING && iny >= NOTHING && inz >= NOTHING) {
    return { pos, norm: Option.some([inx, iny, inz]) };
  }
  return { pos, norm: Option.none() };
};

/** @hime5 effect-three.io.ply.int-reader */
type PlyIntReader = (view: DataView, off: number, le: boolean) => number;

const readI8: PlyIntReader = (view, off) => view.getInt8(off);

const readU8: PlyIntReader = (view, off) => view.getUint8(off);

const readI16: PlyIntReader = (view, off, le) => view.getInt16(off, le);

const readU16: PlyIntReader = (view, off, le) => view.getUint16(off, le);

const readU32: PlyIntReader = (view, off, le) => view.getUint32(off, le);

/** @hime5 effect-three.io.ply.int-readers */
const INT_READERS: ReadonlyMap<string, PlyIntReader> = new Map<string, PlyIntReader>([
  ["char", readI8],
  ["int8", readI8],
  ["uchar", readU8],
  ["uint8", readU8],
  ["short", readI16],
  ["int16", readI16],
  ["ushort", readU16],
  ["uint16", readU16],
  ["uint", readU32],
  ["uint32", readU32],
]);

const readIntByKind = (
  view: DataView,
  off: number,
  spec: Readonly<{ kind: string; le: boolean }>,
): number => {
  const reader = INT_READERS.get(spec.kind);
  if (Predicate.isNotUndefined(reader)) {
    return reader(view, off, spec.le);
  }
  return view.getInt32(off, spec.le);
};

const readScalar = (
  view: DataView,
  off: number,
  spec: Readonly<{ kind: string; byteSize: number; le: boolean }>,
): number => {
  if (spec.kind === "double" || spec.kind === "float64") {
    return view.getFloat64(off, spec.le);
  }
  if (spec.kind === "float" || spec.kind === "float32") {
    return view.getFloat32(off, spec.le);
  }
  return readIntByKind(view, off, spec);
};

const readPropAt = (
  view: DataView,
  base: number,
  spec: Readonly<{ prop: PlyProp | undefined; le: boolean }>,
): number => {
  if (
    Predicate.isUndefined(spec.prop) ||
    base < NOTHING ||
    base + spec.prop.offset + spec.prop.byteSize > view.byteLength
  ) {
    return NOTHING;
  }
  return readScalar(view, base + spec.prop.offset, {
    kind: spec.prop.kind,
    byteSize: spec.prop.byteSize,
    le: spec.le,
  });
};

const readBinTriplet = (
  view: DataView,
  base: number,
  meta: Readonly<{
    props: readonly PlyProp[];
    slots: readonly [number, number, number];
    le: boolean;
  }>,
): readonly [number, number, number] => [
  readPropAt(view, base, { prop: meta.props[meta.slots[X_OFFSET]], le: meta.le }),
  readPropAt(view, base, { prop: meta.props[meta.slots[Y_OFFSET]], le: meta.le }),
  readPropAt(view, base, { prop: meta.props[meta.slots[Z_OFFSET]], le: meta.le }),
];

const collectPlyVertices = (
  meta: PlyHeader,
  readAt: (
    idx: number,
    slots: ReturnType<typeof readPropSlots>,
  ) => Readonly<{
    pos: readonly [number, number, number];
    norm: Option.Option<readonly [number, number, number]>;
  }>,
): Readonly<{ positions: readonly number[]; normals: readonly number[] }> => {
  const slots = readPropSlots(meta.vertProps);
  const positions: number[] = [];
  const normals: number[] = [];
  for (let idx = 0; idx < meta.vertCount; idx += STEP) {
    const sample = readAt(idx, slots);
    positions.push(...sample.pos);
    if (Option.isSome(sample.norm)) {
      normals.push(...sample.norm.value);
    }
  }
  return { positions, normals };
};

const readPlyBinaryVertices = (
  view: DataView,
  meta: PlyHeader,
): Readonly<{ positions: readonly number[]; normals: readonly number[] }> =>
  collectPlyVertices(meta, (idx, slots) => {
    const base = meta.bodyStart + idx * meta.vertStride;
    return {
      pos: readBinTriplet(view, base, {
        props: meta.vertProps,
        slots: slots.pos,
        le: meta.littleEndian,
      }),
      norm: Option.match(slots.norm, {
        onNone: () => Option.none(),
        onSome: (normSlots) =>
          Option.some(
            readBinTriplet(view, base, {
              props: meta.vertProps,
              slots: normSlots,
              le: meta.littleEndian,
            }),
          ),
      }),
    };
  });

const readOnePlyBinaryFace = (
  view: DataView,
  meta: PlyHeader,
  cursor: number,
): Readonly<{ tris: readonly number[]; nextCursor: number }> => {
  if (cursor < NOTHING || cursor + meta.faceCountBytes > view.byteLength) {
    return { tris: [], nextCursor: view.byteLength };
  }
  const count = readIntByKind(view, cursor, { kind: meta.faceCountKind, le: meta.littleEndian });
  let pos = cursor + meta.faceCountBytes;
  const ring: number[] = [];
  for (let item = 0; item < count && pos + meta.faceIndexBytes <= view.byteLength; item += STEP) {
    ring.push(readIntByKind(view, pos, { kind: meta.faceIndexKind, le: meta.littleEndian }));
    pos += meta.faceIndexBytes;
  }
  return { tris: fanTriangulate(ring), nextCursor: pos };
};

const readPlyBinaryFaces = (view: DataView, meta: PlyHeader): readonly number[] => {
  const indices: number[] = [];
  let cursor = meta.bodyStart + meta.vertCount * meta.vertStride;
  for (let face = 0; face < meta.faceCount; face += STEP) {
    const res = readOnePlyBinaryFace(view, meta, cursor);
    indices.push(...res.tris);
    cursor = res.nextCursor;
  }
  return indices;
};

const readPlyAsciiVertices = (
  lines: readonly string[],
  meta: PlyHeader,
): Readonly<{ positions: readonly number[]; normals: readonly number[] }> =>
  collectPlyVertices(meta, (idx, slots) => {
    const tokens = splitTokens(lines[idx] ?? "");
    return {
      pos: [
        toNum(tokens[Math.max(NOTHING, slots.pos[X_OFFSET])]),
        toNum(tokens[Math.max(WHOLE, slots.pos[Y_OFFSET])]),
        toNum(tokens[Math.max(VEC2_SIZE, slots.pos[Z_OFFSET])]),
      ],
      norm: Option.match(slots.norm, {
        onNone: () => Option.none(),
        onSome: (normSlots) =>
          Option.some([
            toNum(tokens[normSlots[X_OFFSET]]),
            toNum(tokens[normSlots[Y_OFFSET]]),
            toNum(tokens[normSlots[Z_OFFSET]]),
          ]),
      }),
    };
  });

const readPlyAsciiFaces = (lines: readonly string[], meta: PlyHeader): readonly number[] => {
  const indices: number[] = [];
  for (let face = 0; face < meta.faceCount; face += STEP) {
    const tokens = splitTokens(lines[meta.vertCount + face] ?? "");
    const count = Math.trunc(toNum(tokens[X_OFFSET]));
    const ring: number[] = [];
    for (let item = 0; item < count && item + STEP < tokens.length; item += STEP) {
      ring.push(Math.trunc(toNum(tokens[item + Y_OFFSET])));
    }
    indices.push(...fanTriangulate(ring));
  }
  return indices;
};

const toPlyBytes = (input: string | Uint8Array): Uint8Array => {
  if (typeof input === "string") {
    return new TextEncoder().encode(input);
  }
  return input;
};

export const parsePlyWithBuilder = (
  input: string | Uint8Array,
  build: (
    positions: readonly number[],
    normals: readonly number[],
    indices: readonly number[],
  ) => BufferGeometry,
): BufferGeometry => {
  const bytes = toPlyBytes(input);
  const { headerEnd, bodyStart } = findEndHeaderByteOffset(bytes);
  const meta = parsePlyHeaderText(
    new TextDecoder().decode(bytes.subarray(NOTHING, headerEnd)),
    bodyStart,
  );
  if (meta.isBinary) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const verts = readPlyBinaryVertices(view, meta);
    return build(verts.positions, verts.normals, readPlyBinaryFaces(view, meta));
  }
  const lines = EffString.split("\n")(new TextDecoder().decode(bytes.subarray(bodyStart)));
  const verts = readPlyAsciiVertices(lines, meta);
  return build(verts.positions, verts.normals, readPlyAsciiFaces(lines, meta));
};
