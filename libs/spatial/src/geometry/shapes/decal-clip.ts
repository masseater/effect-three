import { vec3Dot, vec3Lerp } from "@effect-three/math/math";
import { LONE_ITEM, NOTHING, NO_ITEMS, PAIR_SIZE, Y_OFFSET, Z_OFFSET } from "@effect-three/numbers";
import { Array as EffArray } from "effect";

import type { Vec3 } from "#/types.ts";

/** @hime5 effect-three.geometry.decal.corner */
export interface DecalCorner {
  readonly place: Vec3;
  readonly normal: Vec3;
}

/** @hime5 effect-three.geometry.decal.triangle */
export type DecalTriangle = readonly [DecalCorner, DecalCorner, DecalCorner];

/** @hime5 effect-three.geometry.decal.cut */
interface DecalCut {
  readonly plane: Vec3;
  readonly reach: number;
}

const overhang = ({ plane, reach }: DecalCut, { place }: DecalCorner): number =>
  vec3Dot(place, plane) - reach;

const cutBetween = (cut: DecalCut, from: DecalCorner, to: DecalCorner): DecalCorner => {
  const start = overhang(cut, from);
  const ratio = start / (start - overhang(cut, to));
  return {
    place: vec3Lerp(from.place, to.place, ratio),
    normal: vec3Lerp(from.normal, to.normal, ratio),
  };
};

const rotateTo = ([first, second, third]: DecalTriangle, lead: number): DecalTriangle => {
  if (lead === Y_OFFSET) {
    return [second, third, first];
  }
  if (lead === Z_OFFSET) {
    return [third, first, second];
  }
  return [first, second, third];
};

const trimCorner = (
  cut: DecalCut,
  triangle: DecalTriangle,
  outside: number,
): readonly DecalTriangle[] => {
  const [lost, next, last] = rotateTo(triangle, outside);
  const nearNext = cutBetween(cut, lost, next);
  const nearLast = cutBetween(cut, lost, last);
  if (outside === Y_OFFSET) {
    return [
      [nearLast, next, last],
      [next, nearLast, nearNext],
    ];
  }
  return [
    [next, last, nearNext],
    [nearLast, nearNext, last],
  ];
};

const cutPair = (cut: DecalCut, triangle: DecalTriangle, inside: number): DecalTriangle => {
  const [kept, next, last] = rotateTo(triangle, inside);
  return [kept, cutBetween(cut, kept, next), cutBetween(cut, kept, last)];
};

export const clipDecal =
  (cut: DecalCut) =>
  (triangle: DecalTriangle): readonly DecalTriangle[] => {
    const isOut = EffArray.map((corner: DecalCorner) => overhang(cut, corner) > NOTHING)([
      ...triangle,
    ]);
    const outside = EffArray.countBy(isOut, (isLost) => isLost);
    if (outside === NO_ITEMS) {
      return [triangle];
    }
    if (outside === LONE_ITEM) {
      return trimCorner(cut, triangle, isOut.indexOf(true));
    }
    if (outside === PAIR_SIZE) {
      return [cutPair(cut, triangle, isOut.indexOf(false))];
    }
    return [];
  };
