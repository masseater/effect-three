import {
  BOX_EDGES,
  MAT4_SIZE,
  NOTHING,
  NO_ITEMS,
  STEP,
  VEC3_SIZE,
  VEC4_SIZE,
  WHOLE,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Array as EffArray, Predicate } from "effect";
import type { Option } from "effect";

import type { TexelRead } from "#/renderer/material-hooks/index.ts";

/** @hime5 effect-three.renderer.material-chunks.user-uniform */
export interface UserUniformBinding {
  readonly name: string;
  readonly type: string;
  readonly readValue: () => unknown;
  readonly length?: number;
}

/** @hime5 effect-three.renderer.material-chunks.user-tex-kind */
export type UserTextureKind =
  | "2d"
  | "2d-array"
  | "3d"
  | "cube"
  | "depth-compare"
  | "cube-compare"
  | "storage";

/** @hime5 effect-three.renderer.material-chunks.user-texture */
export interface UserTextureBinding {
  readonly name: string;
  readonly kind: UserTextureKind;
  readonly binding: number;
  readonly getTexture: () => unknown;
  readonly needsSampler?: boolean;
  readonly isDepthSampled?: boolean;
  readonly storageFormat?: string;
  readonly read?: Option.Option<TexelRead>;
}

const uniformWordCount = (entry: UserUniformBinding): number => {
  const count = Math.max(WHOLE, Math.trunc(entry.length ?? WHOLE));
  if (entry.type === "mat4") {
    return count * MAT4_SIZE;
  }
  if (entry.type === "mat3") {
    return count * BOX_EDGES;
  }
  return count * VEC4_SIZE;
};

const readNumericElem = (val: unknown): number => {
  if (Predicate.isNumber(val)) {
    return val;
  }
  if (Predicate.isBoolean(val)) {
    return Number(val);
  }
  return NOTHING;
};

const appendOptAxis = (
  val: Readonly<Record<string, unknown>>,
  primary: string,
  alt: string,
): readonly number[] => {
  if (primary in val) {
    return [readNumericElem(val[primary])];
  }
  if (alt in val) {
    return [readNumericElem(val[alt])];
  }
  return [];
};

const extractVecObjectNums = (val: Readonly<Record<string, unknown>>): readonly number[] => {
  if ("red" in val && "green" in val && "blue" in val) {
    return [
      readNumericElem(val["red"]),
      readNumericElem(val["green"]),
      readNumericElem(val["blue"]),
    ];
  }
  if ("x" in val && "y" in val) {
    return [
      readNumericElem(val["x"]),
      readNumericElem(val["y"]),
      ...appendOptAxis(val, "zz", "z"),
      ...appendOptAxis(val, "ww", "w"),
    ];
  }
  return [];
};

const mapNumericList = (items: readonly unknown[]): readonly number[] => {
  const out: number[] = [];
  for (const item of items) {
    out.push(readNumericElem(item));
  }
  return out;
};

const flattenPrimitiveOrTyped = (val: unknown): readonly number[] => {
  if (Predicate.isNumber(val) || Predicate.isBoolean(val)) {
    return [readNumericElem(val)];
  }
  if (EffArray.isArray(val)) {
    return mapNumericList(val);
  }
  if (val instanceof Float32Array || val instanceof Int32Array || val instanceof Uint32Array) {
    return [...val];
  }
  return [];
};

const flattenUniformNums = (val: unknown): readonly number[] => {
  const direct = flattenPrimitiveOrTyped(val);
  if (direct.length > NO_ITEMS) {
    return direct;
  }
  if (Predicate.isObject(val)) {
    if ("elements" in val) {
      return flattenPrimitiveOrTyped(val["elements"]);
    }
    return extractVecObjectNums(val);
  }
  return [];
};

/** @hime5 effect-three.renderer.material-chunks.pack-views */
interface PackTargetViews {
  readonly f32: Float32Array;
  readonly i32: Int32Array;
  readonly u32: Uint32Array;
}

const writeVec4UniformSlot = (
  views: PackTargetViews,
  spec: Readonly<{ type: string; offset: number; nums: readonly number[] }>,
): number => {
  const isSigned = spec.type === "int" || spec.type === "ivec2";
  const isUnsigned =
    spec.type === "uint" || spec.type === "bool" || spec.type === "uvec2" || spec.type === "uvec3";
  for (let idx = 0; idx < VEC4_SIZE; idx += STEP) {
    const val = spec.nums[idx] ?? NOTHING;
    if (isSigned) {
      views.i32[spec.offset + idx] = Math.trunc(val);
    } else if (isUnsigned) {
      views.u32[spec.offset + idx] = Math.max(NOTHING, Math.trunc(val));
    } else {
      views.f32[spec.offset + idx] = val;
    }
  }
  return VEC4_SIZE;
};

const writeMat3UniformSlot = (
  f32: Float32Array,
  offset: number,
  nums: readonly number[],
): number => {
  for (let col = 0; col < VEC3_SIZE; col += STEP) {
    const src = col * VEC3_SIZE;
    const dst = offset + col * VEC4_SIZE;
    f32[dst] = nums[src] ?? NOTHING;
    f32[dst + Y_OFFSET] = nums[src + Y_OFFSET] ?? NOTHING;
    f32[dst + Z_OFFSET] = nums[src + Z_OFFSET] ?? NOTHING;
  }
  return BOX_EDGES;
};

const writeSingleUniformItem = (
  views: PackTargetViews,
  spec: Readonly<{ type: string; offset: number; value: unknown }>,
): number => {
  const nums = flattenUniformNums(spec.value);
  if (spec.type === "mat4") {
    for (let idx = 0; idx < MAT4_SIZE; idx += STEP) {
      views.f32[spec.offset + idx] = nums[idx] ?? NOTHING;
    }
    return MAT4_SIZE;
  }
  if (spec.type === "mat3") {
    return writeMat3UniformSlot(views.f32, spec.offset, nums);
  }
  return writeVec4UniformSlot(views, { type: spec.type, offset: spec.offset, nums });
};

const readUniformList = (raw: unknown): readonly unknown[] => {
  if (EffArray.isArray(raw)) {
    return raw;
  }
  return [];
};

const writeUniformEntry = (
  views: PackTargetViews,
  entry: UserUniformBinding,
  offset: number,
): number => {
  const raw = entry.readValue();
  if (Predicate.isUndefined(entry.length)) {
    return writeSingleUniformItem(views, { type: entry.type, offset, value: raw });
  }
  const list = readUniformList(raw);
  let cursor = offset;
  const count = Math.max(WHOLE, Math.trunc(entry.length));
  for (let idx = 0; idx < count; idx += STEP) {
    cursor += writeSingleUniformItem(views, { type: entry.type, offset: cursor, value: list[idx] });
  }
  return cursor - offset;
};

export const packUserUniformsBuffer = (uniforms: readonly UserUniformBinding[]): ArrayBuffer => {
  let totalWords = 0;
  for (const entry of uniforms) {
    totalWords += uniformWordCount(entry);
  }
  const buf = new ArrayBuffer(Math.max(VEC4_SIZE, totalWords) * VEC4_SIZE);
  const views: PackTargetViews = {
    f32: new Float32Array(buf),
    i32: new Int32Array(buf),
    u32: new Uint32Array(buf),
  };
  let cursor = 0;
  for (const entry of uniforms) {
    cursor += writeUniformEntry(views, entry, cursor);
  }
  return buf;
};
