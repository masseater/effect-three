import {
  FLIPPED,
  LAST_OFFSET,
  NOTHING,
  NO_ITEMS,
  PAIR_SIZE,
  STEP,
  TWICE,
  WHOLE,
} from "@effect-three/numbers";
import { Array as EffArray, Option, Order, Record as EffRecord, pipe } from "effect";

import { bufferAttribute } from "#/geometry/mesh-helpers.ts";
import type { BufferAttribute, BufferGeometry, GeometryGroup } from "#/types.ts";

const cornersOf = (geometry: BufferGeometry): readonly number[] =>
  geometry.index.pipe(
    Option.map(({ array }) => [...array]),
    Option.orElse(() =>
      EffRecord.get(geometry.attributes, "position").pipe(
        Option.map(({ count }) => EffArray.makeBy(count, (vertex) => vertex)),
      ),
    ),
    Option.getOrElse((): readonly number[] => []),
  );

const indexOf = (corners: readonly number[]): Option.Option<BufferAttribute> =>
  Option.some(bufferAttribute(new Uint32Array(corners), WHOLE));

const trianglesFrom = (
  geometry: BufferGeometry,
  triangleAt: (step: number, corner: (place: number) => number) => readonly number[],
): BufferGeometry => {
  const corners = cornersOf(geometry);
  const cornerAt = (place: number): number => corners[place] ?? NOTHING;
  const count = corners.length - PAIR_SIZE;
  if (count < WHOLE) {
    return { ...geometry, index: indexOf([]), groups: [] };
  }
  const triangles = EffArray.makeBy(count, (step) => triangleAt(step, cornerAt));
  return { ...geometry, index: indexOf(triangles.flat()), groups: [] };
};

export const triangleStripToTriangles = (geometry: BufferGeometry): BufferGeometry =>
  trianglesFrom(geometry, (step, cornerAt) => {
    const first = cornerAt(step);
    const second = cornerAt(step + STEP);
    const third = cornerAt(step + STEP + STEP);
    if (step % TWICE === NOTHING) {
      return [first, second, third];
    }
    return [third, second, first];
  });

export const triangleFanToTriangles = (geometry: BufferGeometry): BufferGeometry =>
  trianglesFrom(geometry, (step, cornerAt) => [
    cornerAt(NOTHING),
    cornerAt(step + STEP),
    cornerAt(step + STEP + STEP),
  ]);

const byMaterial = Order.combine(
  Order.mapInput(Order.Number, ({ materialIndex }: GeometryGroup) => materialIndex),
  Order.mapInput(Order.Number, ({ start }: GeometryGroup) => start),
);

const joinGroups = (groups: readonly GeometryGroup[]): readonly GeometryGroup[] => {
  const joined: GeometryGroup[] = [];
  let start = 0;
  for (const { count, materialIndex } of groups) {
    const last = joined.at(-LAST_OFFSET) ?? { start, count: NOTHING, materialIndex: FLIPPED };
    if (last.materialIndex === materialIndex) {
      joined[joined.length - LAST_OFFSET] = { ...last, count: last.count + count };
    } else {
      joined.push({ start, count, materialIndex });
    }
    start += count;
  }
  return joined;
};

export const mergeGroups = (geometry: BufferGeometry): BufferGeometry => {
  if (geometry.groups.length === NO_ITEMS) {
    return geometry;
  }
  const corners = cornersOf(geometry);
  const groups = pipe(
    geometry.groups,
    EffArray.sortBy<readonly GeometryGroup[]>(byMaterial),
    EffArray.map(({ count, materialIndex, start }) => ({
      start,
      count: Math.min(count, corners.length - start),
      materialIndex,
    })),
  );
  const ordered = EffArray.flatMap(({ count, start }: GeometryGroup) =>
    corners.slice(start, start + count),
  )(groups);
  return { ...geometry, index: indexOf(ordered), groups: joinGroups(groups) };
};
