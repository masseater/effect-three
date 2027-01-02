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
  isClockWise,
  quadraticBezier2Point,
  shapeArea,
} from "./index.ts";

/** @hime5 effect-three.test.curves.nothing */
const NOTHING = 0;

/** @hime5 effect-three.test.curves.sample-table */
const SAMPLE = { n2: 2 } as const;

/** @hime5 effect-three.test.curves.step */
const STEP = 1;

/** @hime5 effect-three.test.curves.twice */
const TWICE = 2;

/** @hime5 effect-three.test.curves.whole */
const WHOLE = 1;

/** @hime5 effect-three.test.curves.runs */
const RUNS = 100;

/** @hime5 effect-three.test.curves.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [WHOLE];

/** @hime5 effect-three.test.curves.authority */
const AUTHORITY = "three@0.188.0 Curve and ShapeUtils";

/** @hime5 effect-three.test.curves.tolerance */
const TOLERANCE = 1e-4;

/** @hime5 effect-three.test.curves.bound */
const BOUND = 10;

/** @hime5 effect-three.test.curves.far-x */
const FAR_X = 3;

/** @hime5 effect-three.test.curves.corner-x */
const CORNER_X = 4;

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
  param: double({ min: 0, max: 1, noNaN: true }),
  offsetX: double({ min: -BOUND, max: BOUND, noNaN: true }),
  offsetY: double({ min: -BOUND, max: BOUND, noNaN: true }),
  offsetZ: double({ min: -BOUND, max: BOUND, noNaN: true }),
});

const maxGap = (left: readonly number[], right: readonly number[]): number => {
  let worst = 0;
  for (let index = 0; index < right.length; index += STEP) {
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
    new ThreeVec2(NOTHING, NOTHING),
    new ThreeVec2(WHOLE, plan.offsetY),
    new ThreeVec2(SAMPLE.n2, NOTHING),
  ).getPoint(plan.param);
  const c3 = new CubicBezierCurve3(
    new ThreeVec3(NOTHING, NOTHING, NOTHING),
    new ThreeVec3(WHOLE, plan.offsetY, plan.offsetZ),
    new ThreeVec3(SAMPLE.n2, plan.offsetX, NOTHING),
    new ThreeVec3(FAR_X, NOTHING, plan.offsetZ),
  ).getPoint(plan.param);
  const el = new EllipseCurve(
    plan.offsetX,
    plan.offsetY,
    RADIUS_X,
    RADIUS_Y,
    NOTHING,
    Math.PI * TWICE,
    false,
    NOTHING,
  ).getPoint(plan.param);
  const cr = new CatmullRomCurve3(
    [
      new ThreeVec3(NOTHING, NOTHING, NOTHING),
      new ThreeVec3(WHOLE, SAMPLE.n2, plan.offsetZ),
      new ThreeVec3(FAR_X, -WHOLE, NOTHING),
      new ThreeVec3(CORNER_X, WHOLE, plan.offsetZ),
    ],
    false,
    "catmullrom",
  ).getPoint(plan.param);
  return { q2, c3, el, cr };
};

const runThreeCurves = (plan: CurvePlan): CurveParityResult => {
  const { q2, c3, el, cr } = buildThreeCurveSamples(plan);
  const contour = [
    new ThreeVec2(NOTHING, NOTHING),
    new ThreeVec2(CORNER_X, NOTHING),
    new ThreeVec2(CORNER_X, FAR_X),
    new ThreeVec2(NOTHING, FAR_X),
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
    [vec2(NOTHING, NOTHING), vec2(WHOLE, plan.offsetY), vec2(SAMPLE.n2, NOTHING)],
    plan.param,
  ),
  c3: cubicBezier3Point(
    [
      vec3(NOTHING, NOTHING, NOTHING),
      vec3(WHOLE, plan.offsetY, plan.offsetZ),
      vec3(SAMPLE.n2, plan.offsetX, NOTHING),
      vec3(FAR_X, NOTHING, plan.offsetZ),
    ],
    plan.param,
  ),
  el: ellipseCurvePoint(
    {
      centerX: plan.offsetX,
      centerY: plan.offsetY,
      radiusX: RADIUS_X,
      radiusY: RADIUS_Y,
      startAngle: 0,
      endAngle: Math.PI * TWICE,
      clockwise: false,
      rotation: 0,
    },
    plan.param,
  ),
  cr: catmullRomCurve3Point(
    [
      vec3(NOTHING, NOTHING, NOTHING),
      vec3(WHOLE, SAMPLE.n2, plan.offsetZ),
      vec3(FAR_X, -WHOLE, NOTHING),
      vec3(CORNER_X, WHOLE, plan.offsetZ),
    ],
    plan.param,
    { closed: false, curveType: "catmullrom" },
  ),
});

const runOwnCurves = (plan: CurvePlan): CurveParityResult => {
  const { q2, c3, el, cr } = buildOwnCurveSamples(plan);
  const contour = [
    vec2(NOTHING, NOTHING),
    vec2(CORNER_X, NOTHING),
    vec2(CORNER_X, FAR_X),
    vec2(NOTHING, FAR_X),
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
  model: () => ({ rectArea: CORNER_X * FAR_X, parityOk: true }),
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
