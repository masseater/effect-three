import { TWICE, WHOLE } from "@effect-three/numbers";

import {
  vec2,
  vec2Distance,
  vec2Equals,
  vec2Normalize,
  vec2Sub,
  vec3,
  vec3Distance,
  vec3Equals,
  vec3Normalize,
  vec3Sub,
} from "#/math/index.ts";
import type { Vec2, Vec3 } from "#/types.ts";

import { CurveBase } from "./curve-base.ts";
import type { CurveTraits } from "./curve-base.ts";
import type { Curve, PointSpace } from "./curve-types.ts";
import {
  catmullRomCurve3Point,
  cubicBezier2Point,
  cubicBezier3Point,
  ellipseCurvePoint,
  lineCurve2Point,
  lineCurve3Point,
  quadraticBezier2Point,
  quadraticBezier3Point,
  splineCurve2Point,
} from "./curves.ts";

class FormulaCurve<Point extends Vec2> extends CurveBase<Point> {
  readonly #evaluate: (param: number) => Point;

  public constructor(
    space: PointSpace<Point>,
    evaluate: (param: number) => Point,
    traits: CurveTraits,
  ) {
    super(space, traits);
    this.#evaluate = evaluate;
  }

  public getPoint(param: number): Point {
    return this.#evaluate(param);
  }
}

/** @hime5 effect-three.curves.formula-curve.straight */
const STRAIGHT: CurveTraits = { resolution: () => WHOLE };

/** @hime5 effect-three.curves.formula-curve.flat */
const FLAT: PointSpace<Vec2> = {
  origin: vec2(),
  distance: vec2Distance,
  isSame: vec2Equals,
  heading: (from, to) => vec2Normalize(vec2Sub(to, from)),
  lift: (point) => vec3(point.x, point.y),
  segment: (start, end) =>
    new FormulaCurve(FLAT, (param) => lineCurve2Point(start, end, param), STRAIGHT),
};

/** @hime5 effect-three.curves.formula-curve.solid */
export const SOLID: PointSpace<Vec3> = {
  origin: vec3(),
  distance: vec3Distance,
  isSame: vec3Equals,
  heading: (from, to) => vec3Normalize(vec3Sub(to, from)),
  lift: (point) => point,
  segment: (start, end) =>
    new FormulaCurve(SOLID, (param) => lineCurve3Point(start, end, param), STRAIGHT),
};

export const planarCurve = (
  evaluate: (param: number) => Vec2,
  traits: CurveTraits = {},
): Curve<Vec2> => new FormulaCurve(FLAT, evaluate, traits);

export const spatialCurve = (
  evaluate: (param: number) => Vec3,
  traits: CurveTraits = {},
): Curve<Vec3> => new FormulaCurve(SOLID, evaluate, traits);

export const { segment: lineCurve } = FLAT;

export const { segment: lineCurve3 } = SOLID;

export const quadraticBezierCurve = (
  ...points: Parameters<typeof quadraticBezier2Point>[0]
): Curve<Vec2> => planarCurve((param) => quadraticBezier2Point(points, param));

export const quadraticBezierCurve3 = (
  ...points: Parameters<typeof quadraticBezier3Point>[0]
): Curve<Vec3> => spatialCurve((param) => quadraticBezier3Point(points, param));

export const cubicBezierCurve = (...points: Parameters<typeof cubicBezier2Point>[0]): Curve<Vec2> =>
  planarCurve((param) => cubicBezier2Point(points, param));

export const cubicBezierCurve3 = (
  ...points: Parameters<typeof cubicBezier3Point>[0]
): Curve<Vec3> => spatialCurve((param) => cubicBezier3Point(points, param));

export const splineCurve = (points: readonly Vec2[]): Curve<Vec2> =>
  planarCurve((param) => splineCurve2Point(points, param), {
    resolution: (divisions) => divisions * points.length,
  });

/** @hime5 effect-three.curves.formula-curve.ellipse-defaults */
const ELLIPSE_DEFAULTS: Parameters<typeof ellipseCurvePoint>[0] = {
  centerX: 0,
  centerY: 0,
  radiusX: 1,
  radiusY: 1,
  startAngle: 0,
  endAngle: Math.PI * TWICE,
  clockwise: false,
  rotation: 0,
};

export const ellipseCurve = (
  options: Readonly<Partial<typeof ELLIPSE_DEFAULTS>> = {},
): Curve<Vec2> => {
  const ellipse = { ...ELLIPSE_DEFAULTS, ...options };
  return planarCurve((param) => ellipseCurvePoint(ellipse, param), {
    resolution: (divisions) => divisions * TWICE,
  });
};

/** @hime5 effect-three.curves.formula-curve.arc-options */
export interface ArcOptions {
  readonly centerX?: number;
  readonly centerY?: number;
  readonly radius?: number;
  readonly startAngle?: number;
  readonly endAngle?: number;
  readonly clockwise?: boolean;
}

export const arcCurve = ({ radius = WHOLE, ...options }: ArcOptions = {}): Curve<Vec2> =>
  ellipseCurve({ ...options, radiusX: radius, radiusY: radius });

export const catmullRomCurve3 = (
  points: readonly Vec3[],
  options: NonNullable<Parameters<typeof catmullRomCurve3Point>[2]> = {},
): Curve<Vec3> =>
  spatialCurve((param) => catmullRomCurve3Point(points, param, options), {
    closed: options.closed ?? false,
  });
