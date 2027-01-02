import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { double, record } from "fast-check";
import { Quaternion as ThreeQuat, Vector3 as ThreeVec3 } from "three";

import { createQuat, createVec3, vec3 } from "./index.ts";

/** @hime5 effect-three.test.mutable-qv.nothing */
const NOTHING = 0;

/** @hime5 effect-three.test.mutable-qv.twice */
const TWICE = 2;

/** @hime5 effect-three.test.mutable-qv.whole */
const WHOLE = 1;

/** @hime5 effect-three.test.mutable-qv.neg-ten */
const NEG_TEN = -10;

/** @hime5 effect-three.test.mutable-qv.runs */
const RUNS = 100;

/** @hime5 effect-three.test.mutable-qv.tol */
const TOL = 1e-4;

/** @hime5 effect-three.test.mutable-qv.seed-a */
const SEED_A = 7;

/** @hime5 effect-three.test.mutable-qv.seed-b */
const SEED_B = 19;

/** @hime5 effect-three.test.mutable-qv.seed-c */
const SEED_C = 43;

/** @hime5 effect-three.test.mutable-qv.seeds */
const FIXED_SEEDS: readonly number[] = [SEED_A, SEED_B, SEED_C];

/** @hime5 effect-three.test.mutable-qv.authority */
const AUTHORITY = "three@0.188.0 Vector3.addScalar and Quaternion.angleTo";

/** @hime5 effect-three.test.mutable-qv.plan */
interface MutableQvPlan {
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly scalar: number;
  readonly angleA: number;
  readonly angleB: number;
}

/** @hime5 effect-three.test.mutable-qv.arb */
const planArb = record<MutableQvPlan>({
  vx: double({ min: NEG_TEN, max: 10, noNaN: true }),
  vy: double({ min: NEG_TEN, max: 10, noNaN: true }),
  vz: double({ min: NEG_TEN, max: 10, noNaN: true }),
  scalar: double({ min: NEG_TEN, max: 10, noNaN: true }),
  angleA: double({ min: -Math.PI, max: Math.PI, noNaN: true }),
  angleB: double({ min: -Math.PI, max: Math.PI, noNaN: true }),
});

const checkVec3AddScalar = (plan: MutableQvPlan): boolean => {
  const own = createVec3(plan.vx, plan.vy, plan.vz);
  const chained = own.addScalar(plan.scalar);
  const ref = new ThreeVec3(plan.vx, plan.vy, plan.vz).addScalar(plan.scalar);
  return (
    chained === own &&
    Math.abs(own.x - ref.x) <= TOL &&
    Math.abs(own.y - ref.y) <= TOL &&
    Math.abs(own.zz - ref.z) <= TOL
  );
};

const checkQuatAngleTo = (plan: MutableQvPlan): boolean => {
  const axisY = vec3(NOTHING, WHOLE, NOTHING);
  const axisX = vec3(WHOLE, NOTHING, NOTHING);
  const qa = createQuat().setFromAxisAngle(axisY, plan.angleA);
  const qb = createQuat().setFromAxisAngle(axisX, plan.angleB);
  const refA = new ThreeQuat().setFromAxisAngle(
    new ThreeVec3(NOTHING, WHOLE, NOTHING),
    plan.angleA,
  );
  const refB = new ThreeQuat().setFromAxisAngle(
    new ThreeVec3(WHOLE, NOTHING, NOTHING),
    plan.angleB,
  );
  const antipodal = createQuat(-qa.x, -qa.y, { zz: -qa.zz, ww: -qa.ww });
  const quarter = createQuat().setFromAxisAngle(axisY, Math.PI / TWICE);
  const ident = createQuat();
  return (
    Math.abs(qa.angleTo(qb) - refA.angleTo(refB)) <= TOL &&
    Math.abs(qa.angleTo(qa)) <= TOL &&
    Math.abs(qa.angleTo(antipodal)) <= TOL &&
    Math.abs(ident.angleTo(quarter) - Math.PI / TWICE) <= TOL
  );
};

const readObs = (observations: readonly Observation[], key: string): unknown => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      return item.value;
    }
  }
  return false;
};

oracleProperty({
  id: "effect-three.math.mutable-vec3-add-scalar-and-quat-angle-to",
  owns: ["src/math/mutable/mutable-quat.ts#createQuat"],
  law: {
    statement:
      "MutableVec3.addScalar and MutableQuat.angleTo match three@0.188.0 within 1e-4, including identity and antipodal quaternion invariance.",
    authority: AUTHORITY,
    limits: "Coordinates and scalars in [-10, 10], angles in [-pi, pi].",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ ok: true }),
  driver: (plan, observe) => {
    observe("addScalar", checkVec3AddScalar(plan));
    observe("angleTo", checkQuatAngleTo(plan));
  },
  check: (_plan, observations, expected) => {
    for (const key of ["addScalar", "angleTo"] as const) {
      const actual = readObs(observations, key);
      if (!Predicate.isBoolean(actual) || actual !== expected.ok) {
        return Option.getOrElse(
          Option.fromUndefinedOr(differs(key, key, actual, expected.ok)),
          () => pass,
        );
      }
    }
    return pass;
  },
});
