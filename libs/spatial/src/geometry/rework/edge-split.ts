import { STEP, VEC3_SIZE, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";

import { makeEmptyArray } from "#/buffers/index.ts";
import { computeVertexNormals } from "#/geometry/attributes.ts";
import { bufferAttribute, bufferGeometry, withBounds } from "#/geometry/mesh-helpers.ts";
import type { BufferAttribute, BufferGeometry } from "#/types.ts";

import { findEdgeSplits } from "./edge-groups.ts";
import { mergeVertices } from "./merge-vertices.ts";

type EdgeSplits = ReturnType<typeof findEdgeSplits>;

const growAttribute =
  (splits: EdgeSplits, cornerCount: number) =>
  (attribute: BufferAttribute): BufferAttribute => {
    const { itemSize, normalized } = attribute;
    const array = makeEmptyArray(attribute.array, (cornerCount + splits.length) * itemSize);
    array.set(attribute.array);
    for (const [order, { vertex }] of splits.entries()) {
      const from = vertex * itemSize;
      array.set(attribute.array.subarray(from, from + itemSize), (cornerCount + order) * itemSize);
    }
    return bufferAttribute(array, itemSize, { normalized });
  };

const splitCorners = (corners: readonly number[], splits: EdgeSplits): BufferAttribute => {
  const indices = new Uint32Array(corners);
  for (const [order, split] of splits.entries()) {
    for (const corner of split.corners) {
      indices[corner] = corners.length + order;
    }
  }
  return bufferAttribute(indices, WHOLE);
};

const splitGeometry = (geometry: BufferGeometry, splits: EdgeSplits): BufferGeometry => {
  const corners = geometry.index.pipe(
    Option.map(({ array }) => [...array]),
    Option.getOrElse((): readonly number[] => []),
  );
  return bufferGeometry(EffRecord.map(growAttribute(splits, corners.length))(geometry.attributes), {
    index: Option.some(splitCorners(corners, splits)),
  });
};

const keepNormals = (
  geometry: BufferGeometry,
  kept: BufferAttribute,
  splits: EdgeSplits,
): BufferGeometry =>
  EffRecord.get(geometry.attributes, "normal").pipe(
    Option.map(({ array }) => {
      const changed = new Set(EffArray.map(({ vertex }: EdgeSplits[number]) => vertex)(splits));
      const normals = new Float32Array(array);
      for (let vertex = 0; vertex < kept.count; vertex += STEP) {
        if (!changed.has(vertex)) {
          const from = vertex * VEC3_SIZE;
          normals.set(kept.array.subarray(from, from + VEC3_SIZE), from);
        }
      }
      const normal = bufferAttribute(normals, VEC3_SIZE);
      return { ...geometry, attributes: { ...geometry.attributes, normal } };
    }),
    Option.getOrElse(() => geometry),
  );

const indexBare = (geometry: BufferGeometry): BufferGeometry => {
  const attributes = pipe(
    geometry.attributes,
    EffRecord.filter((_attribute, name) => name !== "normal"),
  );
  if (Option.isSome(geometry.index)) {
    return { ...geometry, attributes };
  }
  return mergeVertices({ ...geometry, attributes });
};

const splitsOf = ({ attributes, index }: BufferGeometry, angle: number): EdgeSplits =>
  Option.all({ places: EffRecord.get(attributes, "position"), corners: index }).pipe(
    Option.map(({ corners, places }) => findEdgeSplits([...corners.array], places.array, angle)),
    Option.getOrElse((): EdgeSplits => []),
  );

export const edgeSplitGeometry = (
  geometry: BufferGeometry,
  cutOffAngle: number,
  shouldKeepNormals = true,
): BufferGeometry => {
  const normals = EffRecord.get(geometry.attributes, "normal");
  const bare = indexBare(geometry);
  const splits = splitsOf(bare, cutOffAngle);
  const split = withBounds(splitGeometry(bare, splits));
  if (Option.isNone(normals)) {
    return split;
  }
  const smooth = computeVertexNormals(split);
  if (!shouldKeepNormals || Option.isNone(geometry.index)) {
    return smooth;
  }
  return keepNormals(smooth, normals.value, splits);
};
