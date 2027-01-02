import { LAST_OFFSET, NOTHING } from "@effect-three/numbers";

import type { Vec3 } from "#/types.ts";

import type { KnotAxis } from "./basis.ts";
import { calcSurfacePoint, calcVolumePoint } from "./points.ts";

/** @hime5 effect-three.curves.nurbs.surface */
export interface NurbsSurface {
  readonly getPoint: (along: number, across: number) => Vec3;
}

/** @hime5 effect-three.curves.nurbs.volume */
export interface NurbsVolume {
  readonly getPoint: (along: number, across: number, deep: number) => Vec3;
}

export const knotBetween = (
  knots: readonly number[],
  param: number,
  ends: Readonly<{ start?: number; end?: number }> = {},
): number => {
  const first = knots[ends.start ?? NOTHING] ?? NOTHING;
  const last = knots[ends.end ?? knots.length - LAST_OFFSET] ?? NOTHING;
  return first + param * (last - first);
};

export const createNurbsSurface = (
  axes: readonly [KnotAxis, KnotAxis],
  points: Parameters<typeof calcSurfacePoint>[1],
): NurbsSurface => {
  const [first, second] = axes;
  return {
    getPoint: (along, across) =>
      calcSurfacePoint(axes, points, [
        knotBetween(first.knots, along),
        knotBetween(second.knots, across),
      ]),
  };
};

export const createNurbsVolume = (
  axes: readonly [KnotAxis, KnotAxis, KnotAxis],
  points: Parameters<typeof calcVolumePoint>[1],
): NurbsVolume => {
  const [first, second, third] = axes;
  return {
    getPoint: (along, across, deep) =>
      calcVolumePoint(axes, points, [
        knotBetween(first.knots, along),
        knotBetween(second.knots, across),
        knotBetween(third.knots, deep),
      ]),
  };
};
