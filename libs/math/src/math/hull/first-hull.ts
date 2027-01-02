import { FLIPPED, NOTHING, VEC3_SIZE } from "@effect-three/numbers";
import { Array as EffArray, Option } from "effect";

import { box3FromPoints, line3, line3ClosestPointToPoint, triangleNormal } from "#/math/bounds.ts";
import { vec3DistanceSq, vec3Dot } from "#/math/vec3.ts";
import type { Vec3 } from "#/types.ts";

/** @hime5 effect-three.math.first-hull.corner-triple */
export type CornerTriple = readonly [number, number, number];

/** @hime5 effect-three.math.first-hull.first-hull */
export interface FirstHull {
  readonly used: readonly number[];
  readonly faces: readonly CornerTriple[];
}

/** @hime5 effect-three.math.first-hull.no-vertex */
const NO_VERTEX = -1;

export const hullTolerance = (points: readonly Vec3[]): number => {
  const { max, min } = box3FromPoints(points);
  return (
    VEC3_SIZE *
    Number.EPSILON *
    (Math.max(Math.abs(min.x), Math.abs(max.x)) +
      Math.max(Math.abs(min.y), Math.abs(max.y)) +
      Math.max(Math.abs(min.zz), Math.abs(max.zz)))
  );
};

const farthest = (
  points: readonly Vec3[],
  measure: (point: Vec3, index: number) => number,
  floor: number,
): number => {
  let reached = floor;
  let found = NO_VERTEX;
  for (const [index, point] of points.entries()) {
    const distance = measure(point, index);
    if (distance > reached) {
      reached = distance;
      found = index;
    }
  }
  return found;
};

/** @hime5 effect-three.math.first-hull.axis-reads */
const AXIS_READS: readonly ((point: Vec3) => number)[] = [
  ({ x }): number => x,
  ({ y }): number => y,
  ({ zz }): number => zz,
];

/** @hime5 effect-three.math.first-hull.axis-ends */
interface AxisEnds {
  readonly pair: readonly [number, number];
  readonly width: number;
}

const axisEnds = (points: readonly Vec3[], read: (point: Vec3) => number): AxisEnds => {
  const low = farthest(points, (point) => -read(point), Number.NEGATIVE_INFINITY);
  const high = farthest(points, (point) => read(point), Number.NEGATIVE_INFINITY);
  const along = EffArray.map(read)(points);
  return { pair: [low, high], width: (along[high] ?? NOTHING) - (along[low] ?? NOTHING) };
};

const extremePair = (points: readonly Vec3[]): readonly [number, number] => {
  let widest = 0;
  let pair: readonly [number, number] = [NO_VERTEX, NO_VERTEX];
  for (const read of AXIS_READS) {
    const ends = axisEnds(points, read);
    if (ends.width > widest) {
      widest = ends.width;
      ({ pair } = ends);
    }
  }
  return pair;
};

const facesAround = (
  [v0, v1, v2, v3]: readonly [number, number, number, number],
  isBehind: boolean,
): readonly CornerTriple[] => {
  if (isBehind) {
    return [
      [v0, v1, v2],
      [v3, v1, v0],
      [v3, v2, v1],
      [v3, v0, v2],
    ];
  }
  return [
    [v0, v2, v1],
    [v3, v0, v1],
    [v3, v1, v2],
    [v3, v2, v0],
  ];
};

/** @hime5 effect-three.math.first-hull.base-plane */
interface BasePlane {
  readonly corners: CornerTriple;
  readonly height: (point: Vec3) => number;
}

const basePlane = (points: readonly Vec3[]): Option.Option<BasePlane> => {
  const [v0, v1] = extremePair(points);
  return Option.gen(function* baseOf() {
    const start = yield* EffArray.get(points, v0);
    const end = yield* EffArray.get(points, v1);
    const edge = line3(start, end);
    const spread = (point: Vec3): number =>
      vec3DistanceSq(line3ClosestPointToPoint(edge, point, true), point);
    const v2 = farthest(points, spread, NOTHING);
    const third = yield* EffArray.get(points, v2);
    const normal = triangleNormal({ first: start, second: end, third });
    return {
      corners: [v0, v1, v2],
      height: (point): number => vec3Dot(normal, point) - vec3Dot(start, normal),
    };
  });
};

export const firstHull = (points: readonly Vec3[]): Option.Option<FirstHull> =>
  Option.gen(function* hullOf() {
    const { corners, height } = yield* basePlane(points);
    const reach = (point: Vec3, index: number): number => {
      if (corners.includes(index)) {
        return FLIPPED;
      }
      return Math.abs(height(point));
    };
    const top = farthest(points, reach, FLIPPED);
    const peak = yield* EffArray.get(points, top);
    const used = [...corners, top] as const;
    return { used, faces: facesAround(used, height(peak) < NOTHING) };
  });
