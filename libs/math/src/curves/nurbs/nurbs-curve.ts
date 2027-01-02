import { LAST_OFFSET, NOTHING, WHOLE, Y_OFFSET } from "@effect-three/numbers";

import { CurveBase } from "#/curves/curve-base.ts";
import type { Curve } from "#/curves/curve-types.ts";
import { SOLID } from "#/curves/formula-curve.ts";
import { vec3, vec3Normalize } from "#/math/index.ts";
import type { Vec3 } from "#/types.ts";

import type { KnotAxis } from "./basis.ts";
import { calcBSplinePoint, calcNURBSDerivatives, flattenWeight } from "./points.ts";
import { knotBetween } from "./solids.ts";

/** @hime5 effect-three.curves.nurbs.curve-range */
export interface KnotRange {
  readonly start: number;
  readonly end: number;
}

/** @hime5 effect-three.curves.nurbs.curve */
export interface NurbsCurve extends Curve<Vec3> {
  readonly axis: KnotAxis;
  readonly controlPoints: Parameters<typeof calcBSplinePoint>[1];
  readonly range: KnotRange;
}

class WeightedCurve extends CurveBase<Vec3> implements NurbsCurve {
  public readonly axis: NurbsCurve["axis"];
  public readonly controlPoints: NurbsCurve["controlPoints"];
  public readonly range: NurbsCurve["range"];

  public constructor(
    axis: NurbsCurve["axis"],
    controlPoints: NurbsCurve["controlPoints"],
    range: NurbsCurve["range"],
  ) {
    super(SOLID);
    this.axis = axis;
    this.controlPoints = controlPoints;
    this.range = range;
  }

  public getPoint(param: number): Vec3 {
    const knot = knotBetween(this.axis.knots, param, this.range);
    return flattenWeight(calcBSplinePoint(this.axis, this.controlPoints, knot));
  }

  public override getTangent(param: number): Vec3 {
    const at = { param: knotBetween(this.axis.knots, param), order: WHOLE };
    const derivatives = calcNURBSDerivatives(this.axis, this.controlPoints, at);
    return vec3Normalize(derivatives[Y_OFFSET] ?? vec3());
  }
}

export const createNurbsCurve = (
  axis: NurbsCurve["axis"],
  controlPoints: NurbsCurve["controlPoints"],
  range: Readonly<Partial<KnotRange>> = {},
): NurbsCurve =>
  new WeightedCurve(axis, controlPoints, {
    start: range.start ?? NOTHING,
    end: range.end ?? axis.knots.length - LAST_OFFSET,
  });
