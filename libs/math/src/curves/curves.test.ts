import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { double, record } from "fast-check";
import {
  CatmullRomCurve3,
  CubicBezierCurve3,
  EllipseCurve,
  QuadraticBezierCurve,
  ShapeUtils,
  Vector2 as ThreeVec2,
  Vector3 as ThreeVec3,
} from "three";

import { vec2, vec3 } from "#/math/index.ts";

import {
  catmullRomCurve3Point,
  cubicBezier3Point,
  ellipseCurvePoint,
  quadraticBezier2Point,
} from "./curves.ts";
import { isClockWise, shapeArea } from "./shapes.ts";

/** @hime5 effect-three.test.curves.zero */
const ZERO = 0;

/** @hime5 effect-three.test.curves.one */
const ONE = 1;

/** @hime5 effect-three.test.curves.two */
const TWO = 2;

/** @hime5 effect-three.test.curves.runs */
const RUNS = 100;

/** @hime5 effect-three.test.curves.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 effect-three.test.curves.authority */
const AUTHORITY = "three@0.188.0 Curve and ShapeUtils";

/** @hime5 effect-three.test.curves.tolerance */
const TOLERANCE = 1e-4;

/** @hime5 effect-three.test.curves.bound */
const BOUND = 10;

/** @hime5 effect-three.test.curves.three */
const THREE_VAL = 3;

/** @hime5 effect-three.test.curves.four */
const FOUR_VAL = 4;

/** @hime5 effect-three.test.curves.radius-x */
const RADIUS_X = 3;

/** @hime5 effect-three.test.curves.radius-y */
const RADIUS_Y = 2;

/** @hime5 effect-three.test.curves.plan */
interface CurvePlan {
  readonly param: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly offsetZ: number;
}

/** @hime5 effect-three.test.curves.plan-arb */
const planArb = record({
  param: double({ min: ZERO, max: ONE, noNaN: true }),
  offsetX: double({ min: -BOUND, max: BOUND, noNaN: true }),
  offsetY: double({ min: -BOUND, max: BOUND, noNaN: true }),
  offsetZ: double({ min: -BOUND, max: BOUND, noNaN: true }),
});

const maxGap = (left: readonly number[], right: readonly number[]): number => {
  let worst = ZERO;
  for (let index = ZERO; index < right.length; index += ONE) {
    const gap = Math.abs((left[index] ?? Number.NaN) - (right[index] ?? Number.NaN));
    if (Number.isNaN(gap) || gap > worst) {
      worst = gap;
    }
  }
  return worst;
};

/** @hime5 effect-three.test.curves.parity-result */
interface CurveParityResult {
  readonly quad: readonly number[];
  readonly cubic: readonly number[];
  readonly ellipse: readonly number[];
  readonly catmull: readonly number[];
  readonly area: number;
  readonly cw: boolean;
}

const buildThreeCurveSamples = (
  plan: CurvePlan,
): Readonly<{ q2: ThreeVec2; c3: ThreeVec3; el: ThreeVec2; cr: ThreeVec3 }> => {
  const q2 = new QuadraticBezierCurve(
    new ThreeVec2(ZERO, ZERO),
    new ThreeVec2(ONE, plan.offsetY),
    new ThreeVec2(TWO, ZERO),
  ).getPoint(plan.param);
  const c3 = new CubicBezierCurve3(
    new ThreeVec3(ZERO, ZERO, ZERO),
    new ThreeVec3(ONE, plan.offsetY, plan.offsetZ),
    new ThreeVec3(TWO, plan.offsetX, ZERO),
    new ThreeVec3(THREE_VAL, ZERO, plan.offsetZ),
  ).getPoint(plan.param);
  const el = new EllipseCurve(
    plan.offsetX,
    plan.offsetY,
    RADIUS_X,
    RADIUS_Y,
    ZERO,
    Math.PI * TWO,
    false,
    ZERO,
  ).getPoint(plan.param);
  const cr = new CatmullRomCurve3(
    [
      new ThreeVec3(ZERO, ZERO, ZERO),
      new ThreeVec3(ONE, TWO, plan.offsetZ),
      new ThreeVec3(THREE_VAL, -ONE, ZERO),
      new ThreeVec3(FOUR_VAL, ONE, plan.offsetZ),
    ],
    false,
    "catmullrom",
  ).getPoint(plan.param);
  return { q2, c3, el, cr };
};

const runThreeCurves = (plan: CurvePlan): CurveParityResult => {
  const { q2, c3, el, cr } = buildThreeCurveSamples(plan);
  const contour = [
    new ThreeVec2(ZERO, ZERO),
    new ThreeVec2(FOUR_VAL, ZERO),
    new ThreeVec2(FOUR_VAL, THREE_VAL),
    new ThreeVec2(ZERO, THREE_VAL),
  ];
  return {
    quad: [q2.x, q2.y],
    cubic: [c3.x, c3.y, c3.z],
    ellipse: [el.x, el.y],
    catmull: [cr.x, cr.y, cr.z],
    area: ShapeUtils.area(contour),
    cw: ShapeUtils.isClockWise(contour),
  };
};

const buildOwnCurveSamples = (
  plan: CurvePlan,
): Readonly<{
  q2: ReturnType<typeof quadraticBezier2Point>;
  c3: ReturnType<typeof cubicBezier3Point>;
  el: ReturnType<typeof ellipseCurvePoint>;
  cr: ReturnType<typeof catmullRomCurve3Point>;
}> => ({
  q2: quadraticBezier2Point(
    [vec2(ZERO, ZERO), vec2(ONE, plan.offsetY), vec2(TWO, ZERO)],
    plan.param,
  ),
  c3: cubicBezier3Point(
    [
      vec3(ZERO, ZERO, ZERO),
      vec3(ONE, plan.offsetY, plan.offsetZ),
      vec3(TWO, plan.offsetX, ZERO),
      vec3(THREE_VAL, ZERO, plan.offsetZ),
    ],
    plan.param,
  ),
  el: ellipseCurvePoint(
    {
      centerX: plan.offsetX,
      centerY: plan.offsetY,
      radiusX: RADIUS_X,
      radiusY: RADIUS_Y,
      startAngle: ZERO,
      endAngle: Math.PI * TWO,
      clockwise: false,
      rotation: ZERO,
    },
    plan.param,
  ),
  cr: catmullRomCurve3Point(
    [
      vec3(ZERO, ZERO, ZERO),
      vec3(ONE, TWO, plan.offsetZ),
      vec3(THREE_VAL, -ONE, ZERO),
      vec3(FOUR_VAL, ONE, plan.offsetZ),
    ],
    plan.param,
    { closed: false, curveType: "catmullrom" },
  ),
});

const runOwnCurves = (plan: CurvePlan): CurveParityResult => {
  const { q2, c3, el, cr } = buildOwnCurveSamples(plan);
  const contour = [
    vec2(ZERO, ZERO),
    vec2(FOUR_VAL, ZERO),
    vec2(FOUR_VAL, THREE_VAL),
    vec2(ZERO, THREE_VAL),
  ];
  return {
    quad: [q2.x, q2.y],
    cubic: [c3.x, c3.y, c3.zz],
    ellipse: [el.x, el.y],
    catmull: [cr.x, cr.y, cr.zz],
    area: shapeArea(contour),
    cw: isClockWise(contour),
  };
};

const readCurveObs = (observations: readonly Observation[], key: string): unknown => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      return item.value;
    }
  }
  return Number.NaN;
};

oracleProperty({
  id: "effect-three.curves.matches-three-curve-evaluation",
  owns: [
    "src/curves/curves.ts#catmullRomCurve3Point",
    "src/curves/curves.ts#cubicBezier3Point",
    "src/curves/curves.ts#ellipseCurvePoint",
    "src/curves/shapes.ts#shapeArea",
  ],
  law: {
    statement:
      "Bezier, Ellipse, and CatmullRomCurve3 evaluation plus ShapeUtils area and winding match three@0.188.0 within 1e-4.",
    authority: AUTHORITY,
    limits: "Parameters in [0, 1] and control-point offsets in [-10, 10].",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ rectArea: FOUR_VAL * THREE_VAL, parityOk: true }),
  driver: (plan, observe) => {
    const ref = runThreeCurves(plan);
    const own = runOwnCurves(plan);
    const worst = Math.max(
      maxGap(own.quad, ref.quad),
      maxGap(own.cubic, ref.cubic),
      maxGap(own.ellipse, ref.ellipse),
      maxGap(own.catmull, ref.catmull),
      Math.abs(own.area - ref.area),
    );
    observe("rectArea", own.area);
    observe("parityOk", worst <= TOLERANCE && own.cw === ref.cw);
  },
  check: (_plan, observations, expected) => {
    const areaActual = readCurveObs(observations, "rectArea");
    if (!Predicate.isNumber(areaActual) || Math.abs(areaActual - expected.rectArea) > TOLERANCE) {
      return Option.getOrElse(
        Option.fromUndefinedOr(
          differs("rectArea", "rectangle area", areaActual, expected.rectArea),
        ),
        () => pass,
      );
    }
    const okActual = readCurveObs(observations, "parityOk");
    return Option.getOrElse(
      Option.fromUndefinedOr(
        differs("parityOk", "three@0.188.0 curve parity", okActual, expected.parityOk),
      ),
      () => pass,
    );
  },
});
