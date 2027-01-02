import { vec3, vec3Cross, vec3Dot, vec3Normalize, vec3Sub } from "@effect-three/math/math";
import { NOTHING, NO_ITEMS, STEP, TRIANGLE_CORNERS } from "@effect-three/numbers";
import { Array as EffArray, Order, pipe } from "effect";

import { readVec3 } from "#/geometry/mesh-helpers.ts";
import type { NumericTypedArray, Vec3 } from "#/types.ts";

/** @hime5 effect-three.geometry.edge-split.cut-margin */
const CUT_MARGIN = 0.001;

/** @hime5 effect-three.geometry.edge-split.split */
interface EdgeSplit {
  readonly vertex: number;
  readonly corners: readonly number[];
}

/** @hime5 effect-three.geometry.edge-split.side */
interface CornerSides {
  readonly smooth: readonly number[];
  readonly sharp: readonly number[];
}

const cornerNormals = (corners: readonly number[], places: NumericTypedArray): readonly Vec3[] =>
  EffArray.flatMap(([first = NOTHING, second = NOTHING, third = NOTHING]: readonly number[]) => {
    const middle = readVec3(places, second);
    const forward = vec3Sub(readVec3(places, third), middle);
    const backward = vec3Sub(readVec3(places, first), middle);
    const normal = vec3Normalize(vec3Cross(forward, backward));
    return [normal, normal, normal];
  })(EffArray.chunksOf(TRIANGLE_CORNERS)(corners));

const cornersByVertex = (corners: readonly number[]): ReadonlyMap<number, readonly number[]> => {
  const groups = new Map<number, number[]>();
  for (const [corner, vertex] of corners.entries()) {
    groups.getOrInsert(vertex, []).push(corner);
  }
  return new Map(EffArray.sortWith(groups, ([vertex]) => vertex, Order.Number));
};

const sidesAround =
  (group: readonly number[], isSmooth: (own: number, other: number) => boolean) =>
  (lead: number): CornerSides => {
    const others = pipe(
      group,
      EffArray.filter((corner) => corner !== lead),
    );
    return {
      smooth: [
        lead,
        ...pipe(
          others,
          EffArray.filter((corner) => isSmooth(lead, corner)),
        ),
      ],
      sharp: pipe(
        others,
        EffArray.filter((corner) => !isSmooth(lead, corner)),
      ),
    };
  };

const largestSides = (sides: readonly CornerSides[]): CornerSides => {
  const [first = { smooth: [], sharp: [] }] = sides;
  let largest = first;
  for (const side of sides) {
    if (side.smooth.length > largest.smooth.length) {
      largest = side;
    }
  }
  return largest;
};

const splitGroup = (
  group: readonly number[],
  isSmooth: (own: number, other: number) => boolean,
): readonly (readonly number[])[] => {
  const { sharp, smooth } = largestSides(EffArray.map(sidesAround(group, isSmooth))(group));
  if (sharp.length === NO_ITEMS) {
    return [smooth];
  }
  return [smooth, ...splitGroup(sharp, isSmooth)];
};

export const findEdgeSplits = (
  corners: readonly number[],
  places: NumericTypedArray,
  angle: number,
): readonly EdgeSplit[] => {
  const normals = cornerNormals(corners, places);
  const limit = Math.cos(angle) - CUT_MARGIN;
  const isSmooth = (own: number, other: number): boolean =>
    vec3Dot(normals[own] ?? vec3(), normals[other] ?? vec3()) >= limit;
  return EffArray.flatMap(([vertex, group]: readonly [number, readonly number[]]) =>
    EffArray.map((side: readonly number[]) => ({ vertex, corners: side }))(
      splitGroup(group, isSmooth).slice(STEP),
    ),
  )([...cornersByVertex(corners)]);
};
