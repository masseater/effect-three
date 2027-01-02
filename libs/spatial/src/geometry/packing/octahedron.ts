import { MIDPOINT, NOTHING, TWICE, WHOLE, X_OFFSET, Y_OFFSET } from "@effect-three/numbers";
import { Array as EffArray, Option, Order, pipe } from "effect";

import type { Vec3 } from "#/types.ts";

/** @hime5 effect-three.geometry.packing.slack */
const FOLD_SLACK = 0.001;

/** @hime5 effect-three.geometry.packing.octahedral-point */
interface FoldedPoint {
  readonly x: number;
  readonly y: number;
}

/** @hime5 effect-three.geometry.packing.rounding */
type Rounding = (value: number) => number;

/** @hime5 effect-three.geometry.packing.rounding-pair */
interface RoundingPair {
  readonly across: Rounding;
  readonly down: Rounding;
}

/** @hime5 spatial.geometry.packing.octahedron.roundings */
const ROUNDINGS = Object.freeze([
  { across: Math.floor, down: Math.floor },
  { across: Math.ceil, down: Math.floor },
  { across: Math.floor, down: Math.ceil },
  { across: Math.ceil, down: Math.ceil },
]);

const sideOf = (value: number): number => TWICE * Number(value >= NOTHING) - WHOLE;

const unfold = ({ x, y }: FoldedPoint): FoldedPoint => ({
  x: (WHOLE - Math.abs(y)) * sideOf(x),
  y: (WHOLE - Math.abs(x)) * sideOf(y),
});

const pushOut = (value: number, slack: number): number => {
  const half = slack * MIDPOINT;
  if (value > NOTHING) {
    return value + half;
  }
  return value - half;
};

const foldLower = (point: FoldedPoint): FoldedPoint => {
  const folded = unfold(point);
  const slack = WHOLE - Math.abs(folded.x) - Math.abs(folded.y);
  if (slack <= NOTHING) {
    return folded;
  }
  const spread = slack + FOLD_SLACK;
  return { x: pushOut(folded.x, spread), y: pushOut(folded.y, spread) };
};

const foldNormal = ({ x, y, zz }: Vec3): FoldedPoint => {
  const total = Math.abs(x) + Math.abs(y) + Math.abs(zz);
  const point = { x: x / total, y: y / total };
  if (zz < NOTHING) {
    return foldLower(point);
  }
  return point;
};

const quantize = (value: number, limit: number): number =>
  value * (limit + MIDPOINT) + Number(value < NOTHING);

const restore = (code: number, limit: number): number => code / (limit + Number(code >= NOTHING));

const closeness = (normal: Vec3, codes: ArrayLike<number>, limit: number): number => {
  const point = {
    x: restore(codes[X_OFFSET] ?? NOTHING, limit),
    y: restore(codes[Y_OFFSET] ?? NOTHING, limit),
  };
  const depth = WHOLE - Math.abs(point.x) - Math.abs(point.y);
  const [flat = point] = [unfold(point), point].slice(Number(depth >= NOTHING));
  const squares = flat.x * flat.x + flat.y * flat.y + depth * depth;
  const length = Math.sqrt(squares);
  return normal.x * (flat.x / length) + normal.y * (flat.y / length) + normal.zz * (depth / length);
};

export const packOctahedral = (
  normal: Vec3,
  limit: number,
  store: (codes: readonly [number, number]) => ArrayLike<number>,
): ArrayLike<number> => {
  const { x, y } = foldNormal(normal);
  const choices = EffArray.map(({ across, down }: RoundingPair) =>
    store([across(quantize(x, limit)), down(quantize(y, limit))]),
  )(ROUNDINGS);
  return pipe(
    choices,
    EffArray.sortWith((codes) => -closeness(normal, codes, limit), Order.Number),
    EffArray.head,
    Option.getOrElse(() => store([NOTHING, NOTHING])),
  );
};
