import {
  COLUMN_Y_ROW_X,
  NOTHING,
  NO_ITEMS,
  STEP,
  TWICE,
  VEC2_SIZE,
  VEC3_SIZE,
  VEC4_SIZE,
  WHOLE,
  WORD_BYTES,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { bufferAttribute, bufferGeometry, withBounds } from "@effect-three/spatial/geometry";
import { Option, Predicate, String as EffString } from "effect";

import type { BufferGeometry } from "#/types.ts";

import type { MtlMaterialDescriptor } from "./material-contract.ts";
import { splitInlineTokens as splitTokens, toNum } from "./parse-helpers.ts";
import { parsePlyWithBuilder } from "./ply.ts";

/** @hime5 effect-three.io.loaders.stl-header */
const STL_HEADER_BYTES = 80;

/** @hime5 effect-three.io.loaders.stl-tri-bytes */
const STL_TRI_BYTES = 50;

/** @hime5 effect-three.io.loaders.float-bytes */
const FLOAT_BYTES = 4;

const parseObjIndex = (token: string, vertCount: number): number => {
  const raw = EffString.split("/")(token)[X_OFFSET];
  const parsed = Math.trunc(toNum(raw, WHOLE));
  if (parsed < NOTHING) {
    return vertCount + parsed;
  }
  return parsed - STEP;
};

const buildGeometry = (
  positions: readonly number[],
  normals: readonly number[],
  indices: readonly number[],
): BufferGeometry => {
  const attrs: Record<string, ReturnType<typeof bufferAttribute>> = {
    position: bufferAttribute(new Float32Array(positions), VEC3_SIZE),
  };
  if (normals.length > NO_ITEMS && normals.length === positions.length) {
    attrs["normal"] = bufferAttribute(new Float32Array(normals), VEC3_SIZE);
  }
  let indexAttr: Option.Option<ReturnType<typeof bufferAttribute>> = Option.none();
  if (indices.length > NO_ITEMS) {
    indexAttr = Option.some(bufferAttribute(new Uint32Array(indices), WHOLE));
  }
  return withBounds(bufferGeometry(attrs, { index: indexAttr }));
};

const appendObjFace = (tokens: readonly string[], vertCount: number): readonly number[] => {
  const out: number[] = [];
  const first = parseObjIndex(tokens[Y_OFFSET] ?? "1", vertCount);
  for (let idx = 2; idx + STEP < tokens.length; idx += STEP) {
    out.push(
      first,
      parseObjIndex(tokens[idx] ?? "1", vertCount),
      parseObjIndex(tokens[idx + Y_OFFSET] ?? "1", vertCount),
    );
  }
  return out;
};

export const parseObj = (text: string): BufferGeometry => {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const rawLine of EffString.split("\n")(text)) {
    const tokens = splitTokens(rawLine);
    const tag = tokens[X_OFFSET] ?? "";
    if (tag === "v" && tokens.length >= VEC4_SIZE) {
      positions.push(toNum(tokens[Y_OFFSET]), toNum(tokens[Z_OFFSET]), toNum(tokens[W_OFFSET]));
    } else if (tag === "f" && tokens.length >= VEC4_SIZE) {
      indices.push(...appendObjFace(tokens, Math.floor(positions.length / VEC3_SIZE)));
    }
  }
  return buildGeometry(positions, [], indices);
};

const defaultMtl = (name: string): MtlMaterialDescriptor => ({
  name,
  diffuse: [WHOLE, WHOLE, WHOLE],
  specular: [NOTHING, NOTHING, NOTHING],
  ambient: [NOTHING, NOTHING, NOTHING],
  shininess: 0,
  opacity: 1,
});

const readRgbTuple = (tokens: readonly string[]): readonly [number, number, number] => [
  toNum(tokens[Y_OFFSET]),
  toNum(tokens[Z_OFFSET]),
  toNum(tokens[W_OFFSET]),
];

const applyMtlColor = (
  mat: MtlMaterialDescriptor,
  tokens: readonly string[],
): Option.Option<MtlMaterialDescriptor> => {
  const tag = tokens[X_OFFSET] ?? "";
  if (tag === "Kd") {
    return Option.some({ ...mat, diffuse: readRgbTuple(tokens) });
  }
  if (tag === "Ks") {
    return Option.some({ ...mat, specular: readRgbTuple(tokens) });
  }
  if (tag === "Ka") {
    return Option.some({ ...mat, ambient: readRgbTuple(tokens) });
  }
  return Option.none();
};

const applyMtlScalar = (
  mat: MtlMaterialDescriptor,
  tokens: readonly string[],
): MtlMaterialDescriptor => {
  const tag = tokens[X_OFFSET] ?? "";
  if (tag === "Ns") {
    return { ...mat, shininess: toNum(tokens[Y_OFFSET]) };
  }
  if (tag === "d") {
    return { ...mat, opacity: toNum(tokens[Y_OFFSET], WHOLE) };
  }
  if (tag === "Tr") {
    return { ...mat, opacity: WHOLE - toNum(tokens[Y_OFFSET]) };
  }
  return mat;
};

const applyMtlLine = (
  mat: MtlMaterialDescriptor,
  tokens: readonly string[],
): MtlMaterialDescriptor =>
  Option.getOrElse(applyMtlColor(mat, tokens), () => applyMtlScalar(mat, tokens));

/** @hime5 effect-three.io.loaders.mtl-state */
interface MtlParseState {
  readonly materials: Readonly<Record<string, MtlMaterialDescriptor>>;
  readonly current: string;
}

const stepMtlLine = (state: MtlParseState, rawLine: string): MtlParseState => {
  const tokens = splitTokens(rawLine);
  if (tokens[X_OFFSET] === "newmtl" && tokens.length >= VEC2_SIZE) {
    const next = tokens[Y_OFFSET] ?? "default";
    return { current: next, materials: { ...state.materials, [next]: defaultMtl(next) } };
  }
  const existing = state.materials[state.current];
  if (state.current.length > NO_ITEMS && Predicate.isNotUndefined(existing)) {
    return {
      current: state.current,
      materials: { ...state.materials, [state.current]: applyMtlLine(existing, tokens) },
    };
  }
  return state;
};

export const parseMtl = (text: string): Readonly<Record<string, MtlMaterialDescriptor>> => {
  let state: MtlParseState = { materials: {}, current: "" };
  for (const rawLine of EffString.split("\n")(text)) {
    state = stepMtlLine(state, rawLine);
  }
  return state.materials;
};

const readVec3Le = (view: DataView, off: number): readonly [number, number, number] => [
  view.getFloat32(off, true),
  view.getFloat32(off + FLOAT_BYTES, true),
  view.getFloat32(off + FLOAT_BYTES * TWICE, true),
];

const readStlTriangle = (
  view: DataView,
  off: number,
): Readonly<{ positions: readonly number[]; normals: readonly number[] }> => {
  const norm = readVec3Le(view, off);
  const positions: number[] = [];
  const normals: number[] = [];
  for (let vert = 1; vert <= VEC3_SIZE; vert += STEP) {
    positions.push(...readVec3Le(view, off + vert * VEC3_SIZE * FLOAT_BYTES));
    normals.push(...norm);
  }
  return { positions, normals };
};

const parseStlBinary = (bytes: Uint8Array): BufferGeometry => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const triCount = view.getUint32(STL_HEADER_BYTES, true);
  const positions: number[] = [];
  const normals: number[] = [];
  for (let tri = 0; tri < triCount; tri += STEP) {
    const chunk = readStlTriangle(view, STL_HEADER_BYTES + WORD_BYTES + tri * STL_TRI_BYTES);
    positions.push(...chunk.positions);
    normals.push(...chunk.normals);
  }
  return buildGeometry(positions, normals, []);
};

const parseStlAscii = (text: string): BufferGeometry => {
  const positions: number[] = [];
  const normals: number[] = [];
  let activeNorm: readonly [number, number, number] = [NOTHING, WHOLE, NOTHING];
  for (const rawLine of EffString.split("\n")(text)) {
    const tokens = splitTokens(rawLine);
    if (tokens[X_OFFSET] === "facet" && tokens[Y_OFFSET] === "normal") {
      activeNorm = [
        toNum(tokens[Z_OFFSET]),
        toNum(tokens[W_OFFSET]),
        toNum(tokens[COLUMN_Y_ROW_X]),
      ];
    } else if (tokens[X_OFFSET] === "vertex") {
      positions.push(toNum(tokens[Y_OFFSET]), toNum(tokens[Z_OFFSET]), toNum(tokens[W_OFFSET]));
      normals.push(...activeNorm);
    }
  }
  return buildGeometry(positions, normals, []);
};

export const parseStl = (input: string | Uint8Array): BufferGeometry => {
  if (typeof input === "string") {
    return parseStlAscii(input);
  }
  if (input.byteLength >= STL_HEADER_BYTES + WORD_BYTES) {
    const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
    const triCount = view.getUint32(STL_HEADER_BYTES, true);
    if (STL_HEADER_BYTES + WORD_BYTES + triCount * STL_TRI_BYTES === input.byteLength) {
      return parseStlBinary(input);
    }
  }
  return parseStlAscii(new TextDecoder().decode(input));
};

export const parsePly = (input: string | Uint8Array): BufferGeometry =>
  parsePlyWithBuilder(input, buildGeometry);
