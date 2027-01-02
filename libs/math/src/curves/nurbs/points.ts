import { NOTHING, STEP, WHOLE } from "@effect-three/numbers";
import { Array as EffArray } from "effect";

import { vec3, vec3Scale, vec3Sub, vec4, vec4Add, vec4Scale } from "#/math/index.ts";
import type { Vec3 } from "#/types.ts";

import { calcBasisFunctionDerivatives, calcBasisFunctions, calcKoverI, findSpan } from "./basis.ts";
import type { KnotAxis } from "./basis.ts";

type ControlPoint = ReturnType<typeof vec4>;

/** @hime5 effect-three.curves.nurbs.no-weight */
const NO_WEIGHT = vec4(NOTHING, NOTHING, { zz: 0, ww: 0 });

/** @hime5 effect-three.curves.nurbs.weighted-span */
interface WeightedSpan {
  readonly start: number;
  readonly weights: readonly number[];
}

const spanAt = (axis: KnotAxis, param: number): WeightedSpan => {
  const span = findSpan(axis, param);
  return { start: span - axis.degree, weights: calcBasisFunctions(axis, param, span) };
};

const weighPoint = (point: ControlPoint = NO_WEIGHT): ControlPoint => ({
  ...vec4Scale(point, point.ww),
  ww: point.ww,
});

const combine = (
  { start, weights }: WeightedSpan,
  pick: (index: number) => ControlPoint,
): ControlPoint => {
  let total = NO_WEIGHT;
  for (const [slot, weight] of weights.entries()) {
    total = vec4Add(total, vec4Scale(pick(start + slot), weight));
  }
  return total;
};

export const flattenWeight = ({ ww, x, y, zz }: ControlPoint): Vec3 =>
  vec3Scale(vec3(x, y, zz), WHOLE / ww);

export const calcBSplinePoint = (
  axis: KnotAxis,
  points: readonly ControlPoint[],
  param: number,
): ControlPoint => combine(spanAt(axis, param), (index) => weighPoint(points[index]));

export const calcBSplineDerivatives = (
  axis: KnotAxis,
  points: readonly ControlPoint[],
  { order, param }: Readonly<{ param: number; order: number }>,
): readonly ControlPoint[] => {
  const span = findSpan(axis, param);
  return EffArray.map((weights: readonly number[]) =>
    combine({ start: span - axis.degree, weights }, (index) => weighPoint(points[index])),
  )(calcBasisFunctionDerivatives(axis, param, { span, order }));
};

export const calcRationalCurveDerivatives = (
  derivatives: readonly ControlPoint[],
): readonly Vec3[] => {
  const [{ ww: weight } = NO_WEIGHT] = derivatives;
  const curve: Vec3[] = [];
  for (const [order, { x, y, zz }] of derivatives.entries()) {
    let value = vec3(x, y, zz);
    for (let lower = 1; lower <= order; lower += STEP) {
      const factor = calcKoverI(order, lower) * (derivatives[lower] ?? NO_WEIGHT).ww;
      value = vec3Sub(value, vec3Scale(curve[order - lower] ?? vec3(), factor));
    }
    curve.push(vec3Scale(value, WHOLE / weight));
  }
  return curve;
};

export const calcNURBSDerivatives = (
  axis: KnotAxis,
  points: readonly ControlPoint[],
  at: Parameters<typeof calcBSplineDerivatives>[2],
): readonly Vec3[] => calcRationalCurveDerivatives(calcBSplineDerivatives(axis, points, at));

export const calcSurfacePoint = (
  [first, second]: readonly [KnotAxis, KnotAxis],
  points: readonly (readonly ControlPoint[])[],
  [along, across]: readonly [number, number],
): Vec3 => {
  const columns = spanAt(second, across);
  return flattenWeight(
    combine(spanAt(first, along), (row) =>
      combine(columns, (column) => weighPoint((points[row] ?? [])[column])),
    ),
  );
};

export const calcVolumePoint = (
  [first, second, third]: readonly [KnotAxis, KnotAxis, KnotAxis],
  points: readonly (readonly (readonly ControlPoint[])[])[],
  [along, across, deep]: readonly [number, number, number],
): Vec3 => {
  const rows = spanAt(second, across);
  const layers = spanAt(third, deep);
  return flattenWeight(
    combine(spanAt(first, along), (sheet) =>
      combine(rows, (row) =>
        combine(layers, (layer) => weighPoint(((points[sheet] ?? [])[row] ?? [])[layer])),
      ),
    ),
  );
};
