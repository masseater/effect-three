import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";
import { double, integer, record } from "fast-check";
import { Vector3 } from "three";
import {
  gosper as threeGosper,
  hilbert2D as threeHilbert2D,
  hilbert3D as threeHilbert3D,
} from "three/addons/utils/GeometryUtils.js";

import { vec3ToArray } from "#/math/index.ts";
import type { Vec3 } from "#/types.ts";

import { gosper, hilbert2D, hilbert3D } from "./index.ts";

/** @hime5 effect-three.test.fractals-parity.plan */
const PLAN = { tolerance: 1e-6, runs: 100 } as const;

/** @hime5 effect-three.test.fractals-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.fractals-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.fractals-parity.coordinate */
const coordinateArb = double({ min: -5, max: 5, noNaN: true });

/** @hime5 effect-three.test.fractals-parity.case */
const caseArb = record({
  center: record({ x: coordinateArb, y: coordinateArb, zz: coordinateArb }),
  size: double({ min: 0.5, max: 20, noNaN: true }),
  iterations: integer({ min: 0, max: 3 }),
});

/** @hime5 effect-three.test.fractals-parity.plan-shape */
interface FractalCase {
  readonly center: Vec3;
  readonly size: number;
  readonly iterations: number;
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
const flat = EffArray.flatMap(vec3ToArray);

const upstreamFlat = EffArray.flatMap((point: Vector3) => point.toArray());

const compare = (plan: FractalCase): Readonly<Record<string, boolean>> => {
  const { center, iterations, size } = plan;
  const middle = new Vector3(center.x, center.y, center.zz);
  return {
    square: isClose(flat(hilbert2D(plan)), upstreamFlat(threeHilbert2D(middle, size, iterations))),
    cube: isClose(flat(hilbert3D(plan)), upstreamFlat(threeHilbert3D(middle, size, iterations))),
    plain: isClose(flat(hilbert2D()), upstreamFlat(threeHilbert2D())),
    gosper: isClose(flat(gosper(size)), threeGosper(size)),
  };
};

oracleProperty({
  id: "effect-three.curves.fractals-match-three",
  owns: [
    "src/curves/fractals/gosper.ts#gosper",
    "src/curves/fractals/hilbert.ts#hilbert2D",
    "src/curves/fractals/hilbert.ts#hilbert3D",
  ],
  law: {
    statement: "Hilbert and Gosper curves visit the points of three@0.188.0 in the same order.",
    authority: "three@0.188.0 examples/jsm/utils/GeometryUtils.js",
    limits: "Hilbert curves of up to 3 iterations; the Gosper curve has a fixed depth.",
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
        Option.fromUndefinedOr(differs(checkpoint, "three curve", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
