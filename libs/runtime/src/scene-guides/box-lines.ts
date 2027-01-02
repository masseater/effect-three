import { WHOLE } from "@effect-three/numbers";
import { Array as EffArray } from "effect";

import { helperGeometry } from "./parts.ts";
import type { HelperGeometry, Point } from "./parts.ts";

/** @hime5 effect-three.helpers.box-lines.default-color */
export const BOX_COLOR = "#ffff00";

/** @hime5 effect-three.helpers.box-lines.edges */
const EDGES = [
  { from: 0, to: 1 },
  { from: 1, to: 2 },
  { from: 2, to: 3 },
  { from: 3, to: 0 },
  { from: 4, to: 5 },
  { from: 5, to: 6 },
  { from: 6, to: 7 },
  { from: 7, to: 4 },
  { from: 0, to: 4 },
  { from: 1, to: 5 },
  { from: 2, to: 6 },
  { from: 3, to: 7 },
] as const;

/** @hime5 effect-three.helpers.box-lines.bounds */
interface Bounds {
  readonly min: Point;
  readonly max: Point;
}

export const boxCorners = ({ min, max }: Bounds): readonly Point[] =>
  EffArray.flatMap((zz: number) => [
    { x: max.x, y: max.y, zz },
    { x: min.x, y: max.y, zz },
    { x: min.x, y: min.y, zz },
    { x: max.x, y: min.y, zz },
  ])([max.zz, min.zz]);

export const boxEdgeEnds = (bounds: Bounds): readonly Point[] => {
  const corners = boxCorners(bounds);
  return EffArray.flatMap(({ from, to }: (typeof EDGES)[number]) => [
    ...corners.slice(from, from + WHOLE),
    ...corners.slice(to, to + WHOLE),
  ])(EDGES);
};

export const boxLineGeometry = (bounds: Bounds): HelperGeometry => {
  const geometry = helperGeometry(boxCorners(bounds));
  const corners = EffArray.flatMap(({ from, to }: (typeof EDGES)[number]) => [from, to])(EDGES);
  geometry.setIndex(corners);
  geometry.computeBoundingSphere();
  return geometry;
};
