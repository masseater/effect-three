import { MIDPOINT, NOTHING, STEP, VEC2_SIZE, VEC3_SIZE, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Option, Record as EffRecord } from "effect";

import { bufferAttribute, readVec3, withBounds } from "#/geometry/mesh-helpers.ts";
import type { BufferAttribute, BufferGeometry, NumericTypedArray, Vec3 } from "#/types.ts";

import { packOctahedral } from "./octahedron.ts";

/** @hime5 effect-three.geometry.packing.normal-packing */
export type NormalPacking = "angles" | "bytes" | "octahedral-16" | "octahedral-8";

/** @hime5 effect-three.geometry.packing.limits */
const LIMIT = { byte: 127, short: 32_767, unsignedByte: 255, unsignedShort: 65_535 } as const;

const toUnit = (value: number): number => (value + WHOLE) * MIDPOINT;

const packEach = (
  source: BufferAttribute,
  target: NumericTypedArray,
  pack: (normal: Vec3) => ArrayLike<number>,
): BufferAttribute => {
  const itemSize = Math.round(target.length / source.count);
  for (let vertex = 0; vertex < source.count; vertex += STEP) {
    target.set(pack(readVec3(source.array, vertex)), vertex * itemSize);
  }
  return bufferAttribute(target, itemSize, { normalized: true });
};

const packAngles = ({ x, y, zz }: Vec3): readonly number[] => [
  Math.trunc(MIDPOINT * (WHOLE + Math.atan2(y, x) / Math.PI) * LIMIT.unsignedShort),
  Math.trunc(toUnit(zz) * LIMIT.unsignedShort),
];

const packBytes = ({ x, y, zz }: Vec3): readonly number[] =>
  EffArray.map((value: number) => Math.round(toUnit(value) * LIMIT.unsignedByte))([x, y, zz]);

const NORMAL_PACKERS: Readonly<
  Record<NormalPacking, (source: BufferAttribute) => BufferAttribute>
> = {
  angles: (source) => packEach(source, new Uint16Array(source.count * VEC2_SIZE), packAngles),
  bytes: (source) => packEach(source, new Uint8Array(source.count * VEC3_SIZE), packBytes),
  "octahedral-16": (source) =>
    packEach(source, new Int16Array(source.count * VEC2_SIZE), (normal) =>
      packOctahedral(normal, LIMIT.short, (codes) => Int16Array.from(codes)),
    ),
  "octahedral-8": (source) =>
    packEach(source, new Int8Array(source.count * VEC2_SIZE), (normal) =>
      packOctahedral(normal, LIMIT.byte, (codes) => Int8Array.from(codes)),
    ),
};

const replaceAttribute = (
  geometry: BufferGeometry,
  name: string,
  pack: (source: BufferAttribute) => BufferAttribute,
): BufferGeometry =>
  Option.match(EffRecord.get(geometry.attributes, name), {
    onNone: () => geometry,
    onSome: (source) => ({
      ...geometry,
      attributes: { ...geometry.attributes, [name]: pack(source) },
    }),
  });

export const compressNormals = (geometry: BufferGeometry, packing: NormalPacking): BufferGeometry =>
  replaceAttribute(geometry, "normal", NORMAL_PACKERS[packing]);

const spanOf = (
  { array, itemSize }: BufferAttribute,
  component: number,
): Readonly<{ low: number; high: number }> => {
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (let index = component; index < array.length; index += itemSize) {
    const value = array[index] ?? NOTHING;
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  return { low, high };
};

const scaleOf = (low: number, high: number): number => {
  if (high === low) {
    return NOTHING;
  }
  return Math.fround(LIMIT.unsignedShort / (high - low));
};

const quantizeSpans = (source: BufferAttribute): BufferAttribute => {
  const { array, itemSize } = source;
  const quantized = new Uint16Array(array.length);
  for (let component = 0; component < itemSize; component += STEP) {
    const { high, low } = spanOf(source, component);
    const scale = scaleOf(low, high);
    for (let index = component; index < array.length; index += itemSize) {
      quantized[index] = Math.floor(((array[index] ?? NOTHING) - low) * scale);
    }
  }
  return bufferAttribute(quantized, itemSize);
};

export const compressPositions = (geometry: BufferGeometry): BufferGeometry => {
  const { boundingBox, boundingSphere } = withBounds(geometry);
  return {
    ...replaceAttribute(geometry, "position", quantizeSpans),
    boundingBox: Option.orElse(geometry.boundingBox, () => boundingBox),
    boundingSphere: Option.orElse(geometry.boundingSphere, () => boundingSphere),
  };
};

const isWithinUnit = ({ array }: BufferAttribute): boolean => {
  for (const value of array) {
    if (Math.abs(value) > WHOLE) {
      return false;
    }
  }
  return true;
};

const packUvs = (source: BufferAttribute): BufferAttribute => {
  if (!isWithinUnit(source)) {
    return quantizeSpans(source);
  }
  const packed = new Uint16Array(source.array.length);
  for (const [index, value] of source.array.entries()) {
    packed[index] = Math.round(toUnit(value) * LIMIT.unsignedShort);
  }
  return bufferAttribute(packed, VEC2_SIZE, { normalized: true });
};

export const compressUvs = (geometry: BufferGeometry): BufferGeometry =>
  replaceAttribute(geometry, "uv", packUvs);
