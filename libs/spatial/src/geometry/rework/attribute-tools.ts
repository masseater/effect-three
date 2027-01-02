import { NOTHING } from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate, Record as EffRecord, pipe } from "effect";

import { arrayFormatOf, makeEmptyArray } from "#/buffers/index.ts";
import type { BufferAttribute, BufferGeometry } from "#/types.ts";

const isAlike =
  (own: BufferAttribute) =>
  (other: BufferAttribute): boolean =>
    arrayFormatOf(own.array) === arrayFormatOf(other.array) &&
    own.itemSize === other.itemSize &&
    own.normalized === other.normalized;

export const mergeAttributes = (
  attributes: readonly BufferAttribute[],
): Option.Option<BufferAttribute> =>
  EffArray.head(attributes).pipe(
    Option.filter((first) => pipe(attributes, EffArray.every(isAlike(first)))),
    Option.map((first) => {
      const counts = EffArray.map(({ count }: BufferAttribute) => count)(attributes);
      let count = 0;
      for (const part of counts) {
        count += part;
      }
      const array = makeEmptyArray(first.array, count * first.itemSize);
      let offset = 0;
      for (const attribute of attributes) {
        array.set(attribute.array, offset);
        offset += attribute.count * first.itemSize;
      }
      return {
        array,
        count,
        itemSize: first.itemSize,
        normalized: first.normalized,
        usage: "static-draw",
      };
    }),
  );

export const remapAttribute = (
  attribute: BufferAttribute,
  vertices: readonly number[],
): BufferAttribute => {
  const { itemSize } = attribute;
  const array = makeEmptyArray(attribute.array, vertices.length * itemSize);
  for (const [place, vertex] of vertices.entries()) {
    const from = vertex * itemSize;
    array.set(attribute.array.subarray(from, from + itemSize), place * itemSize);
  }
  return { ...attribute, array, count: vertices.length };
};

export const remapGeometry = (
  geometry: BufferGeometry,
  vertices: readonly number[],
): BufferGeometry => {
  const remap = (attribute: BufferAttribute): BufferAttribute =>
    remapAttribute(attribute, vertices);
  const { attributes, extraAttributes, morphAttributes } = geometry;
  let remapped: BufferGeometry = { ...geometry, attributes: EffRecord.map(remap)(attributes) };
  if (Predicate.isNotUndefined(extraAttributes)) {
    remapped = { ...remapped, extraAttributes: EffRecord.map(remap)(extraAttributes) };
  }
  if (Predicate.isNotUndefined(morphAttributes)) {
    const morphs = EffRecord.map(EffArray.map(remap))(morphAttributes);
    remapped = { ...remapped, morphAttributes: morphs };
  }
  return remapped;
};

const bytesOf = ({ array, count, itemSize }: BufferAttribute): number =>
  count * itemSize * array.BYTES_PER_ELEMENT;

export const estimateBytesUsed = ({ attributes, index }: BufferGeometry): number => {
  let bytes = index.pipe(
    Option.map(bytesOf),
    Option.getOrElse(() => NOTHING),
  );
  for (const attribute of EffRecord.values(attributes)) {
    bytes += bytesOf(attribute);
  }
  return bytes;
};
