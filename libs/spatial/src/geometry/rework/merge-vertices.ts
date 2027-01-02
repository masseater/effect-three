import { denormalizeComponent } from "@effect-three/math/math";
import { MIDPOINT, NOTHING, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";

import { arrayFormatOf } from "#/buffers/index.ts";
import { bufferAttribute } from "#/geometry/mesh-helpers.ts";
import type { BufferAttribute, BufferGeometry } from "#/types.ts";

import { remapGeometry } from "./attribute-tools.ts";

/** @hime5 effect-three.geometry.merge-vertices.default-tolerance */
const DEFAULT_TOLERANCE = 1e-4;

/** @hime5 effect-three.geometry.merge-vertices.decade */
const DECADE = 10;

/** @hime5 effect-three.geometry.merge-vertices.short-index-limit */
const SHORT_INDEX_LIMIT = 65_535;

const packCorners = (corners: readonly number[], vertexCount: number): BufferAttribute => {
  if (vertexCount > SHORT_INDEX_LIMIT) {
    return bufferAttribute(new Uint32Array(corners), WHOLE);
  }
  return bufferAttribute(new Uint16Array(corners), WHOLE);
};

const readComponents = (
  { array, itemSize, normalized }: BufferAttribute,
  vertex: number,
): readonly number[] => {
  const raw = [...array.subarray(vertex * itemSize, vertex * itemSize + itemSize)];
  if (!normalized) {
    return raw;
  }
  const format = arrayFormatOf(array);
  return EffArray.map((value: number) => denormalizeComponent(value, format))(raw);
};

const vertexKey = (
  attributes: readonly BufferAttribute[],
  tolerance: number,
): ((vertex: number) => string) => {
  const scale = DECADE ** Math.log10(WHOLE / tolerance);
  const shift = tolerance * MIDPOINT * scale;
  const snap = (value: number): string => String(Math.trunc(value * scale + shift));
  return (vertex) =>
    pipe(
      attributes,
      EffArray.flatMap((attribute) => readComponents(attribute, vertex)),
      EffArray.map(snap),
      EffArray.join(","),
    );
};

const cornerList = (geometry: BufferGeometry, sourceCount: number): readonly number[] =>
  geometry.index.pipe(
    Option.map(({ array }) => [...array]),
    Option.getOrElse(() => EffArray.makeBy(sourceCount, (vertex) => vertex)),
  );

export const mergeVertices = (
  geometry: BufferGeometry,
  tolerance = DEFAULT_TOLERANCE,
): BufferGeometry => {
  const attributes = EffRecord.values(geometry.attributes);
  const [first = { count: 0 }] = attributes;
  const vertices = cornerList(geometry, first.count);
  const keys = EffArray.map(vertexKey(attributes, Math.max(tolerance, Number.EPSILON)))(vertices);
  const vertexOf = new Map<string, number>();
  for (const [corner, key] of keys.entries()) {
    vertexOf.getOrInsert(key, vertices[corner] ?? NOTHING);
  }
  const places = new Map(
    EffArray.map((key: string, place) => [key, place] as const)([...vertexOf.keys()]),
  );
  const corners = EffArray.map((key: string) => places.get(key) ?? NOTHING)(keys);
  return {
    ...remapGeometry(geometry, [...vertexOf.values()]),
    index: Option.some(packCorners(corners, places.size)),
  };
};
