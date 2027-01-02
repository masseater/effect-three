import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";
import { array, boolean, double, record } from "fast-check";
import { Ray, Vector3 } from "three";
import { ConvexHull } from "three/addons/math/ConvexHull.js";
import type { Face } from "three/addons/math/ConvexHull.js";

import { vec3Normalize, vec3ToArray } from "#/math/vec3.ts";
import type { Vec3 } from "#/types.ts";

import type { convexHullFace } from "./index.ts";
import { convexHullEdges, createConvexHull } from "./index.ts";

/** @hime5 effect-three.test.hull-parity.plan */
const PLAN = { tolerance: 1e-9, runs: 200, far: 1000, grid: 2 } as const;

/** @hime5 effect-three.test.hull-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.hull-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.hull-parity.coordinate */
const coordinateArb = double({ min: -4, max: 4, noNaN: true });

/** @hime5 effect-three.test.hull-parity.place */
const placeArb = record({ x: coordinateArb, y: coordinateArb, zz: coordinateArb });

/** @hime5 effect-three.test.hull-parity.case */
const caseArb = record({
  cloud: array(placeArb, { minLength: 8, maxLength: 60 }),
  isSnapped: boolean(),
  origin: placeArb,
  direction: record({
    x: double({ min: 1, max: 4, noNaN: true }),
    y: coordinateArb,
    zz: coordinateArb,
  }),
});

/** @hime5 effect-three.test.hull-parity.plan-shape */
interface HullCase {
  readonly cloud: readonly Vec3[];
  readonly isSnapped: boolean;
  readonly origin: Vec3;
  readonly direction: Vec3;
}

const isClose = (own: readonly number[], upstream: readonly number[]): boolean =>
  own.length === upstream.length &&
  pipe(
    upstream,
    EffArray.every((value, index) => {
      const mine = own[index] ?? Number.NaN;
      return Object.is(mine, value) || Math.abs(mine - value) <= PLAN.tolerance;
    }),
  );
/** @hime5 effect-three.test.hull-parity.edge-size */
interface EdgeSize {
  readonly length: number;
  readonly lengthSquared: number;
}

const vector = ({ x, y, zz }: Vec3): Vector3 => new Vector3(x, y, zz);

const cloudOf = ({ cloud, isSnapped }: HullCase): readonly Vec3[] => {
  const spread = EffArray.map(({ x, y, zz }: Vec3, index) => ({
    x: x + Math.cos(index),
    y: y + Math.sin(index),
    zz: zz + Math.sin(index * index),
  }))(cloud);
  if (!isSnapped) {
    return spread;
  }
  return EffArray.map(({ x, y, zz }: Vec3) => ({
    x: Math.round(x) / PLAN.grid,
    y: Math.round(y) / PLAN.grid,
    zz: Math.round(zz) / PLAN.grid,
  }))(spread);
};

const ownFace = ({
  area,
  constant,
  corners,
  midpoint,
  normal,
}: ReturnType<typeof convexHullFace>): readonly number[] =>
  [
    EffArray.flatMap(vec3ToArray)(corners),
    vec3ToArray(normal),
    vec3ToArray(midpoint),
    constant,
    area,
  ].flat();

const upstreamFace = (face: Face): readonly number[] => {
  const corners = EffArray.map((turn: number) => face.getEdge(turn).head().point.toArray())([
    ...face.normal.toArray().keys(),
  ]);
  return [
    corners.flat(),
    face.normal.toArray(),
    face.midpoint.toArray(),
    face.constant,
    face.area,
  ].flat();
};

const compareEdges = (own: ReturnType<typeof createConvexHull>, upstream: ConvexHull): boolean =>
  isClose(
    EffArray.flatMap((face: ReturnType<typeof convexHullFace>) =>
      EffArray.flatMap(({ length, lengthSquared }: EdgeSize) => [length, lengthSquared])(
        convexHullEdges(face),
      ),
    )(own.faces),
    EffArray.flatMap((face: Face) =>
      EffArray.flatMap((turn: number) => {
        const edge = face.getEdge(turn);
        return [edge.length(), edge.lengthSquared()];
      })([...face.normal.toArray().keys()]),
    )(upstream.faces),
  );

const compare = (plan: HullCase): Readonly<Record<string, boolean>> => {
  const points = cloudOf(plan);
  const own = createConvexHull(points);
  const upstream = new ConvexHull().setFromPoints(EffArray.map(vector)(points));
  const ray = { origin: plan.origin, direction: vec3Normalize(plan.direction) };
  const hit = upstream.intersectRay(
    new Ray(vector(ray.origin), vector(ray.direction)),
    new Vector3(),
  );
  return {
    faces: isClose(
      EffArray.flatMap(ownFace)(own.faces),
      EffArray.flatMap(upstreamFace)(upstream.faces),
    ),
    edges: compareEdges(own, upstream),
    contains: own.containsPoint(plan.origin) === upstream.containsPoint(vector(plan.origin)),
    ray: isClose(
      own
        .intersectRay(ray)
        .pipe(
          Option.match({ onNone: () => [PLAN.far], onSome: (point) => [...vec3ToArray(point)] }),
        ),
      Option.fromNullishOr(hit).pipe(
        Option.match({ onNone: () => [PLAN.far], onSome: (point) => point.toArray() }),
      ),
    ),
  };
};

oracleProperty({
  id: "effect-three.math.hull-matches-three",
  owns: [
    "src/math/hull/convex-hull.ts#createConvexHull",
    "src/math/hull/first-hull.ts#firstHull",
    "src/math/hull/grow-hull.ts#growHull",
    "src/math/hull/hull-face.ts#convexHullFace",
  ],
  law: {
    statement:
      "The convex hull of a point cloud has the faces of three@0.188.0 in the same order, and answers ray and containment queries alike.",
    authority: "three@0.188.0 examples/jsm/math/ConvexHull.js",
    limits:
      "Clouds of 8 to 60 points, half of them snapped to a grid with many coplanar and repeated points.",
  },
  histories: { arbitrary: caseArb, runs: PLAN.runs, fixedSeeds: FIXED_SEEDS },
  model: () => true,
  driver: (plan, observe) => {
    for (const [name, isSame] of EffRecord.toEntries(compare(plan))) {
      observe(name, isSame);
    }
  },
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three hull", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
