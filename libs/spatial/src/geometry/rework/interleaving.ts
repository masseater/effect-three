import { NOTHING, STEP } from "@effect-three/numbers";
import { Array as EffArray, Option, pipe } from "effect";

import { createBufferGeometryHandle } from "#/buffer-geometry/index.ts";
import {
  arrayFormatOf,
  createBufferAttribute,
  createInterleavedBuffer,
  createInterleavedBufferAttribute,
  makeEmptyArray,
} from "#/buffers/index.ts";
import type { AttributeView, MutableInterleavedBuffer } from "#/buffers/index.ts";
import type { MutableBufferAttribute, MutableBufferGeometry } from "#/types.ts";

const sumOf = (sizes: readonly number[]): number => {
  let total = 0;
  for (const size of sizes) {
    total += size;
  }
  return total;
};

const isSameFormat =
  (own: AttributeView) =>
  (other: AttributeView): boolean =>
    arrayFormatOf(own.array) === arrayFormatOf(other.array);

const spreadInto = (
  buffer: Readonly<MutableInterleavedBuffer>,
  source: AttributeView,
  offset: number,
): MutableBufferAttribute => {
  const { itemSize, normalized } = source;
  const target = createInterleavedBufferAttribute(buffer, itemSize, { offset, normalized });
  for (let vertex = 0; vertex < source.count; vertex += STEP) {
    for (let component = 0; component < itemSize; component += STEP) {
      target.setComponent(vertex, component, source.getComponent(vertex, component));
    }
  }
  return target;
};

const mixInto = (attributes: readonly AttributeView[]): readonly MutableBufferAttribute[] => {
  const sizes = EffArray.map(({ itemSize }: AttributeView) => itemSize)(attributes);
  const lengths = EffArray.map(({ array }: AttributeView) => array.length)(attributes);
  const [{ array } = { array: new Float32Array() }] = attributes;
  const buffer = createInterleavedBuffer(makeEmptyArray(array, sumOf(lengths)), sumOf(sizes));
  return EffArray.map((attribute: AttributeView, place) =>
    spreadInto(buffer, attribute, sumOf(sizes.slice(NOTHING, place))),
  )(attributes);
};

export const interleaveAttributes = (
  attributes: readonly AttributeView[],
): Option.Option<readonly MutableBufferAttribute[]> =>
  EffArray.head(attributes).pipe(
    Option.filter((first) => pipe(attributes, EffArray.every(isSameFormat(first)))),
    Option.map(() => mixInto(attributes)),
  );

export const deinterleaveAttribute = (attribute: AttributeView): MutableBufferAttribute => {
  const { array, itemSize, ...options } = attribute.toDescriptor();
  return createBufferAttribute(array, itemSize, options);
};

export const deepCloneAttribute = (attribute: AttributeView): MutableBufferAttribute => {
  if ("data" in attribute) {
    return deinterleaveAttribute(attribute);
  }
  return attribute.clone();
};

export const deinterleaveGeometry = (
  geometry: Pick<MutableBufferGeometry, "toDescriptor">,
): MutableBufferGeometry => createBufferGeometryHandle(geometry.toDescriptor());
