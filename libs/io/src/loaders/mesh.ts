import { FOUR, ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { bufferAttribute, bufferGeometry, withBounds } from "@effect-three/spatial/geometry";
import { Option, Predicate, String as EffString } from "effect";

import type { BufferGeometry, MtlMaterialDescriptor } from "#/types.ts";

import { splitInlineTokens as splitTokens, toNum } from "./parse-helpers.ts";
import { parsePlyWithBuilder } from "./ply.ts";

/** @hime5 effect-three.io.loaders.stl-header */
const STL_HEADER_BYTES = 80;

/** @hime5 effect-three.io.loaders.stl-tri-bytes */
const STL_TRI_BYTES = 50;

/** @hime5 effect-three.io.loaders.float-bytes */
const FLOAT_BYTES = 4;

const parseObjIndex = (token: string, vertCount: number): number => {
  const raw = EffString.split("/")(token)[ZERO];
  const parsed = Math.trunc(toNum(raw, ONE));
  if (parsed < ZERO) {
    return vertCount + parsed;
  }
  return parsed - ONE;
};

const buildGeometry = (
  positions: readonly number[],
  normals: readonly number[],
  indices: readonly number[],
): BufferGeometry => {
  const attrs: Record<string, ReturnType<typeof bufferAttribute>> = {
    position: bufferAttribute(new Float32Array(positions), THREE),
  };
  if (normals.length > ZERO && normals.length === positions.length) {
    attrs["normal"] = bufferAttribute(new Float32Array(normals), THREE);
  }
  let indexAttr: Option.Option<ReturnType<typeof bufferAttribute>> = Option.none();
  if (indices.length > ZERO) {
    indexAttr = Option.some(bufferAttribute(new Uint32Array(indices), ONE));
  }
  return withBounds(bufferGeometry(attrs, { index: indexAttr }));
};

const appendObjFace = (tokens: readonly string[], vertCount: number): readonly number[] => {
  const out: number[] = [];
  const first = parseObjIndex(tokens[ONE] ?? "1", vertCount);
  for (let idx = TWO; idx + ONE < tokens.length; idx += ONE) {
    out.push(
      first,
      parseObjIndex(tokens[idx] ?? "1", vertCount),
      parseObjIndex(tokens[idx + ONE] ?? "1", vertCount),
    );
  }
  return out;
};

export const parseObj = (text: string): BufferGeometry => {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const rawLine of EffString.split("\n")(text)) {
    const tokens = splitTokens(rawLine);
    const tag = tokens[ZERO] ?? "";
    if (tag === "v" && tokens.length >= FOUR) {
      positions.push(toNum(tokens[ONE]), toNum(tokens[TWO]), toNum(tokens[THREE]));
    } else if (tag === "f" && tokens.length >= FOUR) {
      indices.push(...appendObjFace(tokens, Math.floor(positions.length / THREE)));
    }
  }
  return buildGeometry(positions, [], indices);
};

const defaultMtl = (name: string): MtlMaterialDescriptor => ({
  name,
  diffuse: [ONE, ONE, ONE],
  specular: [ZERO, ZERO, ZERO],
  ambient: [ZERO, ZERO, ZERO],
  shininess: ZERO,
  opacity: ONE,
});

const readRgbTuple = (tokens: readonly string[]): readonly [number, number, number] => [
  toNum(tokens[ONE]),
  toNum(tokens[TWO]),
  toNum(tokens[THREE]),
];

const applyMtlColor = (
  mat: MtlMaterialDescriptor,
  tokens: readonly string[],
): Option.Option<MtlMaterialDescriptor> => {
  const tag = tokens[ZERO] ?? "";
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
  const tag = tokens[ZERO] ?? "";
  if (tag === "Ns") {
    return { ...mat, shininess: toNum(tokens[ONE]) };
  }
  if (tag === "d") {
    return { ...mat, opacity: toNum(tokens[ONE], ONE) };
  }
  if (tag === "Tr") {
    return { ...mat, opacity: ONE - toNum(tokens[ONE]) };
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
  if (tokens[ZERO] === "newmtl" && tokens.length >= TWO) {
    const next = tokens[ONE] ?? "default";
    return { current: next, materials: { ...state.materials, [next]: defaultMtl(next) } };
  }
  const existing = state.materials[state.current];
  if (state.current.length > ZERO && Predicate.isNotUndefined(existing)) {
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
  view.getFloat32(off + FLOAT_BYTES * TWO, true),
];

const readStlTriangle = (
  view: DataView,
  off: number,
): Readonly<{ positions: readonly number[]; normals: readonly number[] }> => {
  const norm = readVec3Le(view, off);
  const positions: number[] = [];
  const normals: number[] = [];
  for (let vert = ONE; vert <= THREE; vert += ONE) {
    positions.push(...readVec3Le(view, off + vert * THREE * FLOAT_BYTES));
    normals.push(...norm);
  }
  return { positions, normals };
};

const parseStlBinary = (bytes: Uint8Array): BufferGeometry => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const triCount = view.getUint32(STL_HEADER_BYTES, true);
  const positions: number[] = [];
  const normals: number[] = [];
  for (let tri = ZERO; tri < triCount; tri += ONE) {
    const chunk = readStlTriangle(view, STL_HEADER_BYTES + FOUR + tri * STL_TRI_BYTES);
    positions.push(...chunk.positions);
    normals.push(...chunk.normals);
  }
  return buildGeometry(positions, normals, []);
};

const parseStlAscii = (text: string): BufferGeometry => {
  const positions: number[] = [];
  const normals: number[] = [];
  let activeNorm: readonly [number, number, number] = [ZERO, ONE, ZERO];
  for (const rawLine of EffString.split("\n")(text)) {
    const tokens = splitTokens(rawLine);
    if (tokens[ZERO] === "facet" && tokens[ONE] === "normal") {
      activeNorm = [toNum(tokens[TWO]), toNum(tokens[THREE]), toNum(tokens[FOUR])];
    } else if (tokens[ZERO] === "vertex") {
      positions.push(toNum(tokens[ONE]), toNum(tokens[TWO]), toNum(tokens[THREE]));
      normals.push(...activeNorm);
    }
  }
  return buildGeometry(positions, normals, []);
};

export const parseStl = (input: string | Uint8Array): BufferGeometry => {
  if (typeof input === "string") {
    return parseStlAscii(input);
  }
  if (input.byteLength >= STL_HEADER_BYTES + FOUR) {
    const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
    const triCount = view.getUint32(STL_HEADER_BYTES, true);
    if (STL_HEADER_BYTES + FOUR + triCount * STL_TRI_BYTES === input.byteLength) {
      return parseStlBinary(input);
    }
  }
  return parseStlAscii(new TextDecoder().decode(input));
};

export const parsePly = (input: string | Uint8Array): BufferGeometry =>
  parsePlyWithBuilder(input, buildGeometry);
