import { euler, mat4Compose, quatIdentity } from "@effect-three/math/math";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";
import { array, boolean, double, record } from "fast-check";
import { Euler, Mesh, SphereGeometry, Vector3 } from "three";
import type { BufferGeometry as UpstreamGeometry } from "three";
import { ConvexGeometry } from "three/addons/geometries/ConvexGeometry.js";
import { DecalGeometry } from "three/addons/geometries/DecalGeometry.js";
import { LoftGeometry } from "three/addons/geometries/LoftGeometry.js";

import { convexGeometry, decalGeometry, loftGeometry, sphereGeometry } from "#/geometry/index.ts";
import type { BufferGeometry as OwnGeometry, Vec3 } from "#/types.ts";

/** @hime5 effect-three.test.cut-shapes-parity.plan */
const PLAN = {
  tolerance: 3e-5,
  runs: 60,
  columns: 5,
  rim: 0.3,
  ball: { radius: 1, widthSegments: 9, heightSegments: 7 },
} as const;

/** @hime5 effect-three.test.cut-shapes-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.cut-shapes-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.cut-shapes-parity.coordinate */
const coordinateArb = double({ min: -2, max: 2, noNaN: true });

/** @hime5 effect-three.test.cut-shapes-parity.place */
const placeArb = record({ x: coordinateArb, y: coordinateArb, zz: coordinateArb });

/** @hime5 effect-three.test.cut-shapes-parity.size */
const sizeArb = double({ min: 0.4, max: 3, noNaN: true });

/** @hime5 effect-three.test.cut-shapes-parity.case */
const caseArb = record({
  size: record({ x: sizeArb, y: sizeArb, zz: sizeArb }),
  cloud: array(placeArb, { minLength: 8, maxLength: 30 }),
  turn: placeArb,
  radius: double({ min: 0.01, max: 1, noNaN: true }),
  isFirst: boolean(),
  isSecond: boolean(),
  isThird: boolean(),
});

/** @hime5 effect-three.test.cut-shapes-parity.plan-shape */
interface ShapeCase {
  readonly size: Vec3;
  readonly cloud: readonly Vec3[];
  readonly turn: Vec3;
  readonly radius: number;
  readonly isFirst: boolean;
  readonly isSecond: boolean;
  readonly isThird: boolean;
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

const numbersOf = (
  attribute: Option.Option<Readonly<{ array: ArrayLike<number> }>>,
): readonly number[] =>
  attribute.pipe(
    Option.map(({ array: numbers }) =>
      EffArray.makeBy(numbers.length, (at) => numbers[at] ?? Number.NaN),
    ),
    Option.getOrElse((): readonly number[] => []),
  );

const matches = (own: OwnGeometry, upstream: UpstreamGeometry): boolean =>
  isClose(numbersOf(own.index), numbersOf(Option.fromNullOr(upstream.index))) &&
  pipe(
    EffArray.union(EffRecord.keys(own.attributes), EffRecord.keys(upstream.attributes)),
    EffArray.every((name) =>
      isClose(
        numbersOf(EffRecord.get(own.attributes, name)),
        numbersOf(EffRecord.get(upstream.attributes, name)),
      ),
    ),
  );

const vector = ({ x, y, zz }: Vec3): Vector3 => new Vector3(x, y, zz);

const spread = (cloud: readonly Vec3[]): readonly Vec3[] =>
  EffArray.map(({ x, y, zz }: Vec3, index) => ({
    x: x + Math.cos(index),
    y: y + Math.sin(index),
    zz: zz + Math.sin(index * index),
  }))(cloud);

const sectionsOf = ({ cloud, radius }: ShapeCase): readonly (readonly Vec3[])[] =>
  EffArray.map(({ x, y, zz }: Vec3, row) =>
    EffArray.makeBy(PLAN.columns, (column) => ({
      x: x + Math.cos(column) * (radius + PLAN.rim),
      y: y + Math.sin(column) * (radius + PLAN.rim),
      zz: zz + row + row + row + row + row,
    })),
  )(cloud);

const compareDecal = ({ cloud, size, turn }: ShapeCase): boolean => {
  const [position = turn] = cloud;
  const ball = new SphereGeometry(
    PLAN.ball.radius,
    PLAN.ball.widthSegments,
    PLAN.ball.heightSegments,
  );
  const mesh = new Mesh(ball);
  mesh.scale.copy(vector(size));
  mesh.position.copy(vector(turn));
  mesh.updateMatrixWorld();
  const turned = new Euler(turn.x, turn.y, turn.zz);
  const own = decalGeometry({
    geometry: sphereGeometry(PLAN.ball),
    matrixWorld: mat4Compose(turn, quatIdentity(), size),
    position,
    orientation: euler(turn.x, turn.y, { zz: turn.zz }),
    size,
  });
  return matches(own, new DecalGeometry(mesh, vector(position), turned, vector(size)));
};

const compareLoft = (plan: ShapeCase): boolean => {
  const sections = sectionsOf(plan);
  const upstreamSections = EffArray.map(EffArray.map(vector))(sections);
  return matches(
    loftGeometry(sections, {
      isClosed: plan.isFirst,
      hasStartCap: plan.isSecond,
      hasEndCap: plan.isThird,
    }),
    new LoftGeometry(upstreamSections, {
      closed: plan.isFirst,
      capStart: plan.isSecond,
      capEnd: plan.isThird,
    }),
  );
};

const compare = (plan: ShapeCase): Readonly<Record<string, boolean>> => {
  const points = spread(plan.cloud);
  const upstreamPoints = EffArray.map(vector)(points);
  return {
    convex: matches(convexGeometry(points), new ConvexGeometry(upstreamPoints)),
    loft: compareLoft(plan),
    decal: compareDecal(plan),
  };
};

oracleProperty({
  id: "effect-three.geometry.cut-shapes-match-three",
  owns: [
    "src/geometry/shapes/convex.ts#convexGeometry",
    "src/geometry/shapes/decal.ts#decalGeometry",
    "src/geometry/shapes/loft.ts#loftGeometry",
  ],
  law: {
    statement:
      "The extra geometry builders give the indices, positions, normals and texture coordinates of three@0.188.0.",
    authority: "three@0.188.0 examples/jsm/geometries",
    limits: "Up to 7 segments a side; the decal is cut from a scaled sphere.",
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
        Option.fromUndefinedOr(differs(checkpoint, "three geometry", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
