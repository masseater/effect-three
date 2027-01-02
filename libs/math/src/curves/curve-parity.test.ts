import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Predicate, Record as EffRecord, pipe } from "effect";
import { boolean, constantFrom, double, integer, record, tuple } from "fast-check";
import {
  ArcCurve,
  CatmullRomCurve3,
  CubicBezierCurve,
  CubicBezierCurve3,
  CurvePath as ThreeCurvePath,
  EllipseCurve,
  LineCurve,
  LineCurve3,
  Path as ThreePath,
  QuadraticBezierCurve,
  QuadraticBezierCurve3,
  ShapePath as ThreeShapePath,
  SplineCurve,
  Vector2,
  Vector3,
} from "three";
import type { CatmullRomCurve3CurveType } from "three";

import type { Vec2, Vec3 } from "#/types.ts";

import {
  arcCurve,
  catmullRomCurve3,
  createCurvePath,
  createPath,
  createShapePath,
  cubicBezierCurve,
  cubicBezierCurve3,
  ellipseCurve,
  lineCurve,
  lineCurve3,
  quadraticBezierCurve,
  quadraticBezierCurve3,
  splineCurve,
} from "./index.ts";

/** @hime5 effect-three.test.curve-parity.plan */
const CURVE_PLAN = {
  tolerance: 1e-6,
  runs: 100,
  divisions: 9,
  segments: 6,
  steps: 5,
  quarter: 4,
  radius: 1.5,
  inner: 0.5,
  turn: 0.7,
  unit: 4,
} as const;

/** @hime5 effect-three.test.curve-parity.kinds */
const KINDS: Readonly<Record<CatmullRomCurve3CurveType, boolean>> = {
  centripetal: true,
  chordal: true,
  catmullrom: true,
};

/** @hime5 effect-three.test.curve-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.curve-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.curve-parity.compared-curves */
interface CurvePair {
  readonly own: unknown;
  readonly upstream: unknown;
}

const vectorNumbers = (value: unknown): readonly number[] => {
  if (value instanceof Vector3) {
    return [value.x, value.y, value.z];
  }
  if (value instanceof Vector2) {
    return [value.x, value.y];
  }
  return [];
};

const numberLeaves = (value: unknown): readonly number[] => {
  const numbers = vectorNumbers(value);
  if (numbers.length > FIRST_SEED) {
    return numbers;
  }
  if (typeof value === "number") {
    return [value];
  }
  if (Predicate.isObject(value)) {
    return EffArray.flatMap(numberLeaves)(EffRecord.values({ ...value }));
  }
  return [];
};

const isClose = ({ own, upstream }: CurvePair): boolean => {
  const mine = numberLeaves(own);
  const theirs = numberLeaves(upstream);
  return (
    mine.length === theirs.length &&
    pipe(
      theirs,
      EffArray.every(
        (value, index) =>
          Object.is(mine[index], value) ||
          Math.abs((mine[index] ?? Number.NaN) - value) <= CURVE_PLAN.tolerance,
      ),
    )
  );
};

/** @hime5 effect-three.test.curve-parity.probe */
interface CurveProbe {
  readonly getPoint: (param: number) => unknown;
  readonly getPointAt: (param: number) => unknown;
  readonly getTangent: (param: number) => unknown;
  readonly getTangentAt: (param: number) => unknown;
  readonly getPoints: (divisions?: number) => unknown;
  readonly getSpacedPoints: (divisions?: number) => unknown;
  readonly getLength: () => number;
  readonly getLengths: (divisions?: number) => unknown;
}

const probe = (curve: CurveProbe): unknown => [
  curve.getLength(),
  curve.getLengths(CURVE_PLAN.divisions),
  curve.getPoints(CURVE_PLAN.divisions),
  curve.getPoints(),
  curve.getSpacedPoints(CURVE_PLAN.divisions),
  curve.getSpacedPoints(),
  ...EffArray.makeBy(CURVE_PLAN.steps, (step) => {
    const param = step / (CURVE_PLAN.steps - FIRST_SEED);
    return [
      curve.getPoint(param),
      curve.getPointAt(param),
      curve.getTangent(param),
      curve.getTangentAt(param),
    ];
  }),
];

/** @hime5 effect-three.test.curve-parity.probe-pair */
interface ProbePair {
  readonly own: CurveProbe;
  readonly upstream: CurveProbe;
}

/** @hime5 effect-three.test.curve-parity.coordinate */
const coordinateArb = integer({ min: -16, max: 16 }).map((step) => step / CURVE_PLAN.quarter);

/** @hime5 effect-three.test.curve-parity.point */
const pointArb = record({ x: coordinateArb, y: coordinateArb, zz: coordinateArb });

/** @hime5 effect-three.test.curve-parity.case */
const caseArb = record({
  points: tuple(pointArb, pointArb, pointArb, pointArb),
  closed: boolean(),
  kind: constantFrom(...EffRecord.keys(KINDS)),
  isEvenOdd: boolean(),
  clockwise: boolean(),
  start: double({ min: -3, max: 3, noNaN: true }),
  end: double({ min: -3, max: 3, noNaN: true }),
  nesting: integer({ min: 1, max: 4 }),
});

/** @hime5 effect-three.test.curve-parity.case-shape */
interface CurveCase {
  readonly points: readonly [Vec3, Vec3, Vec3, Vec3];
  readonly closed: boolean;
  readonly kind: CatmullRomCurve3CurveType;
  readonly isEvenOdd: boolean;
  readonly clockwise: boolean;
  readonly start: number;
  readonly end: number;
  readonly nesting: number;
}

const flat = (point: Vec2): Vector2 => new Vector2(point.x, point.y);

const solid = (point: Vec3): Vector3 => new Vector3(point.x, point.y, point.zz);

const roundPairs = ({ points, ...turn }: CurveCase): Readonly<Record<string, ProbePair>> => {
  const [first] = points;
  const ellipse = {
    centerX: first.x,
    centerY: first.y,
    radiusX: CURVE_PLAN.radius,
    radiusY: CURVE_PLAN.inner,
    startAngle: turn.start,
    endAngle: turn.end,
    clockwise: turn.clockwise,
    rotation: CURVE_PLAN.turn,
  };
  const ends = [turn.start, turn.end, turn.clockwise] as const;
  return {
    ellipse: {
      own: ellipseCurve(ellipse),
      upstream: new EllipseCurve(
        first.x,
        first.y,
        CURVE_PLAN.radius,
        CURVE_PLAN.inner,
        ...ends,
        CURVE_PLAN.turn,
      ),
    },
    arc: {
      own: arcCurve({
        centerX: first.x,
        centerY: first.y,
        radius: CURVE_PLAN.radius,
        startAngle: turn.start,
        endAngle: turn.end,
        clockwise: turn.clockwise,
      }),
      upstream: new ArcCurve(first.x, first.y, CURVE_PLAN.radius, ...ends),
    },
  };
};

const planarPairs = ({ points }: CurveCase): Readonly<Record<string, ProbePair>> => {
  const [first, second, third, fourth] = points;
  return {
    line: { own: lineCurve(first, second), upstream: new LineCurve(flat(first), flat(second)) },
    quadratic: {
      own: quadraticBezierCurve(first, second, third),
      upstream: new QuadraticBezierCurve(flat(first), flat(second), flat(third)),
    },
    cubic: {
      own: cubicBezierCurve(first, second, third, fourth),
      upstream: new CubicBezierCurve(flat(first), flat(second), flat(third), flat(fourth)),
    },
    spline: {
      own: splineCurve(points),
      upstream: new SplineCurve(EffArray.map(flat)(points)),
    },
  };
};

const spatialPairs = ({ points, closed, kind }: CurveCase): Readonly<Record<string, ProbePair>> => {
  const [first, second, third, fourth] = points;
  return {
    solidLine: {
      own: lineCurve3(first, second),
      upstream: new LineCurve3(solid(first), solid(second)),
    },
    solidQuadratic: {
      own: quadraticBezierCurve3(first, second, third),
      upstream: new QuadraticBezierCurve3(solid(first), solid(second), solid(third)),
    },
    solidCubic: {
      own: cubicBezierCurve3(first, second, third, fourth),
      upstream: new CubicBezierCurve3(solid(first), solid(second), solid(third), solid(fourth)),
    },
    catmullRom: {
      own: catmullRomCurve3(points, { closed, curveType: kind, tension: CURVE_PLAN.turn }),
      upstream: new CatmullRomCurve3(EffArray.map(solid)(points), closed, kind, CURVE_PLAN.turn),
    },
  };
};

const framePair = ({ points, closed }: CurveCase): CurvePair => {
  const own = catmullRomCurve3(points, { closed }).computeFrenetFrames(CURVE_PLAN.segments, closed);
  const upstream = new CatmullRomCurve3(EffArray.map(solid)(points), closed).computeFrenetFrames(
    CURVE_PLAN.segments,
    closed,
  );
  return {
    own: [own.tangents, own.normals, own.binormals],
    upstream: [upstream.tangents, upstream.normals, upstream.binormals],
  };
};

const curvePathPair = ({ points, closed }: CurveCase): ProbePair => {
  const [first, second, third, fourth] = points;
  const own = createCurvePath(
    lineCurve3(first, second),
    quadraticBezierCurve3(second, third, fourth),
  );
  own.setAutoClose(closed);
  own.closePath();
  const upstream = new ThreeCurvePath<Vector3>();
  upstream.add(new LineCurve3(solid(first), solid(second)));
  upstream.add(new QuadraticBezierCurve3(solid(second), solid(third), solid(fourth)));
  upstream.autoClose = closed;
  upstream.closePath();
  return { own, upstream };
};

const ownPath = (plan: CurveCase): CurveProbe => {
  const { closed, clockwise, end: endAngle, points, start: startAngle } = plan;
  const [first, second, third, fourth] = points;
  const angles = { startAngle, endAngle, clockwise };
  const path = createPath([first, second])
    .quadraticCurveTo(third, fourth)
    .bezierCurveTo(first, second, third)
    .splineThru([fourth, first])
    .arc({ centerX: second.x, centerY: second.y, radius: CURVE_PLAN.radius, ...angles })
    .ellipse({
      centerX: third.x,
      centerY: third.y,
      radiusX: CURVE_PLAN.inner,
      radiusY: CURVE_PLAN.radius,
      rotation: CURVE_PLAN.turn,
      ...angles,
    });
  path.setAutoClose(closed);
  return path;
};

const upstreamPath = ({ closed, clockwise, end, points, start }: CurveCase): ThreePath => {
  const [first, second, third, fourth] = points;
  const path = new ThreePath([flat(first), flat(second)])
    .quadraticCurveTo(third.x, third.y, fourth.x, fourth.y)
    .bezierCurveTo(first.x, first.y, second.x, second.y, third.x, third.y)
    .splineThru([flat(fourth), flat(first)])
    .arc(second.x, second.y, CURVE_PLAN.radius, start, end, clockwise)
    .ellipse(
      third.x,
      third.y,
      CURVE_PLAN.inner,
      CURVE_PLAN.radius,
      start,
      end,
      clockwise,
      CURVE_PLAN.turn,
    );
  path.autoClose = closed;
  return path;
};

const squareAt = (center: Vec2, half: number, flip: boolean): readonly Vec2[] => {
  const corners = [
    { x: center.x - half, y: center.y - half },
    { x: center.x + half, y: center.y - half },
    { x: center.x + half, y: center.y + half },
    { x: center.x - half, y: center.y + half },
    { x: center.x - half, y: center.y - half },
  ];
  if (flip) {
    return EffArray.reverse(corners);
  }
  return corners;
};

const nestedRings = ({ clockwise, nesting, points }: CurveCase): readonly (readonly Vec2[])[] => {
  const [first, , third] = points;
  const beside = { x: third.x + CURVE_PLAN.unit * CURVE_PLAN.unit, y: third.y };
  const nested = EffArray.makeBy(nesting, (depth) =>
    squareAt(first, nesting - depth, clockwise && depth === nesting - FIRST_SEED),
  );
  return [...nested, squareAt(beside, nesting, clockwise)];
};

const measureShape = (
  shape: Readonly<{ holes: readonly unknown[]; extractPoints: (divisions: number) => unknown }>,
): unknown => [shape.holes.length, shape.extractPoints(CURVE_PLAN.divisions)];

const ruleOf = ({
  isEvenOdd,
}: CurveCase): NonNullable<Parameters<ReturnType<typeof createShapePath>["toShapes"]>[0]> => {
  if (isEvenOdd) {
    return "evenodd";
  }
  return "nonzero";
};

const ownShapes = (plan: CurveCase): unknown => {
  const path = createShapePath();
  for (const [start, ...rest] of EffArray.filter(
    nestedRings(plan),
    EffArray.isReadonlyArrayNonEmpty,
  )) {
    path.moveTo(start);
    for (const point of rest) {
      path.lineTo(point);
    }
  }
  return EffArray.map(measureShape)(path.toShapes(ruleOf(plan)));
};

const upstreamShapes = (plan: CurveCase): unknown => {
  const path = new ThreeShapePath();
  path.userData = { style: { fillRule: ruleOf(plan) } };
  for (const [start, ...rest] of EffArray.filter(
    nestedRings(plan),
    EffArray.isReadonlyArrayNonEmpty,
  )) {
    path.moveTo(start.x, start.y);
    for (const point of rest) {
      path.lineTo(point.x, point.y);
    }
  }
  return EffArray.map(measureShape)(path.toShapes());
};

const pathPairs = (plan: CurveCase): Readonly<Record<string, ProbePair>> => ({
  chain: curvePathPair(plan),
  path: { own: ownPath(plan), upstream: upstreamPath(plan) },
});

const probePair = ({ own, upstream }: ProbePair): CurvePair => ({
  own: probe(own),
  upstream: probe(upstream),
});

oracleProperty({
  id: "effect-three.curves.match-every-three-curve",
  owns: [
    "src/curves/curve-base.ts#CurveBase",
    "src/curves/curve-path.ts#createCurvePath",
    "src/curves/formula-curve.ts#ellipseCurve",
    "src/curves/frenet.ts#curveFrenetFrames",
    "src/curves/path.ts#createPath",
    "src/curves/shape-path.ts#createShapePath",
  ],
  law: {
    statement:
      "Every curve, path and nested outline gives the points, lengths, tangents and frames of its three@0.188.0 counterpart.",
    authority: "three@0.188.0 extras/core and extras/curves",
    limits: "Coordinates in [-4, 4]; outlines are up to 4 nested squares beside another one.",
  },
  histories: { arbitrary: caseArb, runs: CURVE_PLAN.runs, fixedSeeds: FIXED_SEEDS },
  model: () => true,
  driver: (plan, observe) => {
    const probed = { ...roundPairs(plan), ...planarPairs(plan), ...spatialPairs(plan) };
    for (const [name, pair] of EffRecord.toEntries({ ...probed, ...pathPairs(plan) })) {
      const expected = probePair(pair);
      observe(name, isClose(expected));
    }
    observe("frames", isClose(framePair(plan)));
    observe("outlines", isClose({ own: ownShapes(plan), upstream: upstreamShapes(plan) }));
  },
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three curve", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
