import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";
import { array, double, integer, record } from "fast-check";
import { Vector3, Vector4 } from "three";
import { NURBSCurve } from "three/addons/curves/NURBSCurve.js";
import { NURBSSurface } from "three/addons/curves/NURBSSurface.js";
import {
  calcBSplineDerivatives as threeBSplineDerivatives,
  calcBasisFunctionDerivatives as threeBasisDerivatives,
  calcKoverI as threeKoverI,
} from "three/addons/curves/NURBSUtils.js";
import { NURBSVolume } from "three/addons/curves/NURBSVolume.js";

import { vec4ToArray } from "#/math/index.ts";

import {
  calcBSplineDerivatives,
  calcBasisFunctionDerivatives,
  calcKoverI,
  createNurbsCurve,
  createNurbsSurface,
  createNurbsVolume,
  findSpan,
} from "./index.ts";

/** @hime5 effect-three.test.nurbs-parity.plan */
const PLAN = {
  tolerance: 1e-6,
  runs: 100,
  points: 6,
  depth: 3,
  order: 2,
  samples: 5,
  grid: 4,
  inset: 0.9321,
  range: 4,
} as const;

/** @hime5 effect-three.test.nurbs-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.nurbs-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.nurbs-parity.coordinate */
const coordinateArb = double({ min: -PLAN.range, max: PLAN.range, noNaN: true });

/** @hime5 effect-three.test.nurbs-parity.control-point */
const controlArb = record({
  x: coordinateArb,
  y: coordinateArb,
  zz: coordinateArb,
  ww: double({ min: 0.25, max: 2, noNaN: true }),
});

/** @hime5 effect-three.test.nurbs-parity.case */
const caseArb = record({
  degree: integer({ min: 1, max: 3 }),
  gaps: array(double({ min: 0.1, max: 1, noNaN: true }), {
    minLength: PLAN.points,
    maxLength: PLAN.points,
  }),
  cloud: array(controlArb, {
    minLength: PLAN.points * PLAN.points * PLAN.depth,
    maxLength: PLAN.points * PLAN.points * PLAN.depth,
  }),
});

type Cloud = NonNullable<Parameters<typeof createNurbsCurve>[1]>;

const clampedKnots = (
  degree: number,
  points: number,
  gaps: readonly number[],
): readonly number[] => {
  const knots = EffArray.makeBy(degree + FIRST_SEED, () => degree - degree);
  let reached = degree - degree;
  for (const gap of gaps.slice(FIRST_SEED, points - degree)) {
    reached += gap;
    knots.push(reached);
  }
  return [...knots, ...EffArray.makeBy(degree + FIRST_SEED, () => reached + FIRST_SEED)];
};

const upstreamPoint = ({ ww, x, y, zz }: Cloud[number]): Vector4 => new Vector4(x, y, zz, ww);

const upstreamNumbers = (point: Vector4): readonly number[] => point.toArray();

const upstreamRow = EffArray.map(upstreamPoint);

const isClose = (own: readonly number[], upstream: readonly number[]): boolean =>
  own.length === upstream.length &&
  pipe(
    upstream,
    EffArray.every(
      (value, index) => Math.abs((own[index] ?? Number.NaN) - value) <= PLAN.tolerance,
    ),
  );

const flat = ({ x, y, zz }: Readonly<{ x: number; y: number; zz: number }>): readonly number[] => [
  x,
  y,
  zz,
];

/** @hime5 effect-three.test.nurbs-parity.sample-params */
const PARAMS = EffArray.makeBy(PLAN.samples, (step) => step / PLAN.grid);

/** @hime5 effect-three.test.nurbs-parity.plan-shape */
interface NurbsCase {
  readonly degree: number;
  readonly gaps: readonly number[];
  readonly cloud: Cloud;
}

const sampleParams = (sample: (param: number) => readonly number[]): readonly number[] =>
  EffArray.flatMap(sample)(PARAMS);

const sampleGrid = (
  sample: (along: number, across: number) => readonly number[],
): readonly number[] => sampleParams((along) => sampleParams((across) => sample(along, across)));

const compareCurve = ({ cloud, degree, gaps }: NurbsCase): Readonly<Record<string, boolean>> => {
  const knots = clampedKnots(degree, PLAN.points, gaps);
  const points = EffArray.map((point: Cloud[number], index) => ({
    ...point,
    x: index + point.x / PLAN.depth / PLAN.range,
  }))(cloud.slice(degree, degree + PLAN.points));
  const theirs = EffArray.map(upstreamPoint)(points);
  const range = { start: degree, end: knots.length - degree };
  const own = createNurbsCurve({ degree, knots }, points, range);
  const upstream = new NURBSCurve(degree, [...knots], theirs, range.start, range.end);
  const whole = createNurbsCurve({ degree, knots }, points);
  const wholeUpstream = new NURBSCurve(degree, [...knots], theirs);
  return {
    points: isClose(
      sampleParams((param) => flat(own.getPoint(param))),
      sampleParams((param) => upstream.getPoint(param).toArray()),
    ),
    tangents: isClose(
      sampleParams((param) => flat(whole.getTangent(param * PLAN.inset))),
      sampleParams((param) => wholeUpstream.getTangent(param * PLAN.inset).toArray()),
    ),
  };
};

const compareDerivatives = ({
  cloud,
  degree,
  gaps,
}: NurbsCase): Readonly<Record<string, boolean>> => {
  const knots = clampedKnots(degree, PLAN.points, gaps);
  const points = cloud.slice(degree, degree + PLAN.points);
  const theirs = EffArray.map(upstreamPoint)(points);
  const axis = { degree, knots };
  const span = findSpan(axis, FIRST_SEED);
  return {
    derivatives: isClose(
      sampleParams((param) =>
        EffArray.flatMap(vec4ToArray)(
          calcBSplineDerivatives(axis, points, { param, order: PLAN.order }),
        ),
      ),
      sampleParams((param) =>
        EffArray.flatMap(upstreamNumbers)(
          threeBSplineDerivatives(degree, [...knots], theirs, param, PLAN.order),
        ),
      ),
    ),
    basis: isClose(
      calcBasisFunctionDerivatives(axis, FIRST_SEED, { span, order: degree }).flat(),
      threeBasisDerivatives(span, FIRST_SEED, degree, degree, [...knots]).flat(),
    ),
    choices: isClose([calcKoverI(PLAN.points, degree)], [threeKoverI(PLAN.points, degree)]),
  };
};

const solidAxes = ({ degree, gaps }: NurbsCase): Parameters<typeof createNurbsVolume>[0] => [
  { degree, knots: clampedKnots(degree, PLAN.points, gaps) },
  { degree: FIRST_SEED, knots: clampedKnots(FIRST_SEED, PLAN.points, EffArray.reverse(gaps)) },
  { degree: PLAN.order, knots: clampedKnots(PLAN.order, PLAN.depth, gaps) },
];

const compareSurface = (plan: NurbsCase): Readonly<Record<string, boolean>> => {
  const [wide, tall] = solidAxes(plan);
  const sheet = pipe(plan.cloud, EffArray.chunksOf(PLAN.points), EffArray.take(PLAN.points));
  const own = createNurbsSurface([wide, tall], sheet);
  const upstream = new NURBSSurface(
    wide.degree,
    tall.degree,
    [...wide.knots],
    [...tall.knots],
    EffArray.map(upstreamRow)(sheet),
  );
  const target = new Vector3();
  return {
    surface: isClose(
      sampleGrid((along, across) => flat(own.getPoint(along, across))),
      sampleGrid((along, across) => {
        upstream.getPoint(along, across, target);
        return target.toArray();
      }),
    ),
  };
};

const compareVolume = (plan: NurbsCase): Readonly<Record<string, boolean>> => {
  const axes = solidAxes(plan);
  const [wide, tall, deep] = axes;
  const volume = pipe(plan.cloud, EffArray.chunksOf(PLAN.depth), EffArray.chunksOf(PLAN.points));
  const own = createNurbsVolume(axes, volume);
  const upstream = new NURBSVolume(
    wide.degree,
    tall.degree,
    deep.degree,
    [...wide.knots],
    [...tall.knots],
    [...deep.knots],
    EffArray.map(EffArray.map(upstreamRow))(volume),
  );
  const target = new Vector3();
  return {
    volume: isClose(
      sampleGrid((along, across) => flat(own.getPoint(along, across, along))),
      sampleGrid((along, across) => {
        upstream.getPoint(along, across, along, target);
        return target.toArray();
      }),
    ),
  };
};

oracleProperty({
  id: "effect-three.curves.nurbs-match-three",
  owns: [
    "src/curves/nurbs/basis.ts#calcBasisFunctionDerivatives",
    "src/curves/nurbs/basis.ts#calcBasisFunctions",
    "src/curves/nurbs/basis.ts#findSpan",
    "src/curves/nurbs/nurbs-curve.ts#createNurbsCurve",
    "src/curves/nurbs/points.ts#calcRationalCurveDerivatives",
    "src/curves/nurbs/solids.ts#createNurbsSurface",
    "src/curves/nurbs/solids.ts#createNurbsVolume",
  ],
  law: {
    statement:
      "NURBS curves, surfaces and volumes give the points, tangents and derivatives of three@0.188.0.",
    authority: "three@0.188.0 examples/jsm/curves/NURBS*.js",
    limits: "Clamped knots of degree 1 to 3, 6 points a side, weights from 0.25 to 2.",
  },
  histories: { arbitrary: caseArb, runs: PLAN.runs, fixedSeeds: FIXED_SEEDS },
  model: () => true,
  driver: (plan, observe) => {
    for (const [name, isSame] of EffRecord.toEntries({
      ...compareCurve(plan),
      ...compareDerivatives(plan),
      ...compareSurface(plan),
      ...compareVolume(plan),
    })) {
      observe(name, isSame);
    }
  },
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three NURBS", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
