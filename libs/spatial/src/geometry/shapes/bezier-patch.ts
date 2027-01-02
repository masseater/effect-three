import { CUBIC_WEIGHT, NOTHING, TWICE, WHOLE } from "@effect-three/numbers";
import { Array as EffArray } from "effect";

/** @hime5 effect-three.geometry.bezier-patch.curve */
export interface Curve {
  readonly cubed: number;
  readonly squared: number;
  readonly linear: number;
  readonly fixed: number;
}

/** @hime5 effect-three.geometry.bezier-patch.basis */
const BEZIER_BASIS: readonly Curve[] = [
  { cubed: -1, squared: 3, linear: -3, fixed: 1 },
  { cubed: 3, squared: -6, linear: 3, fixed: 0 },
  { cubed: -3, squared: 3, linear: 0, fixed: 0 },
  { cubed: 1, squared: 0, linear: 0, fixed: 0 },
];

export const curveOf = ([
  cubed = NOTHING,
  squared = NOTHING,
  linear = NOTHING,
  fixed = NOTHING,
]: readonly number[]): Curve => ({ cubed, squared, linear, fixed });

const curveDot = (own: Curve, other: Curve): number =>
  own.cubed * other.cubed +
  own.squared * other.squared +
  own.linear * other.linear +
  own.fixed * other.fixed;

const applyRows = (rows: readonly Curve[], curve: Curve): Curve =>
  curveOf(EffArray.map((row: Curve) => curveDot(row, curve))(rows));

export const solveBezier = (controls: readonly Curve[]): readonly Curve[] => {
  const columns = EffArray.map((basis: Curve) => applyRows(controls, basis))(BEZIER_BASIS);
  return EffArray.map((basis: Curve) => applyRows(columns, basis))(BEZIER_BASIS);
};

export const powersOf = (ratio: number): Curve => ({
  cubed: ratio * ratio * ratio,
  squared: ratio * ratio,
  linear: ratio,
  fixed: WHOLE,
});

export const slopesOf = (ratio: number): Curve => ({
  cubed: ratio * ratio * CUBIC_WEIGHT,
  squared: ratio * TWICE,
  linear: WHOLE,
  fixed: NOTHING,
});

export const sampleBezier = (solved: readonly Curve[], down: Curve, across: Curve): number =>
  curveDot(applyRows(solved, down), across);
