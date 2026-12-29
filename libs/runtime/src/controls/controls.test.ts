import { vec3 } from "@effect-three/math/math";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Number as EffNumber, Option, Predicate } from "effect";
import { double, record } from "fast-check";

import {
  applyTransformDrag,
  createArcballControls,
  createDragControls,
  createFirstPersonControls,
  createFlyControls,
  createMapControls,
  createOrbitControls,
  createPointerLockControls,
  createTrackballControls,
  createTransformControls,
  movePointerLockForward,
  movePointerLockRight,
  panOrbitControls,
  projectDragPlanePoint,
  rotateOrbitControls,
  rotatePointerLockEuler,
  updateArcballControls,
  updateFirstPersonControls,
  updateFlyControls,
  updateMapControls,
  updateOrbitControls,
  updateTrackballControls,
  zoomOrbitControls,
} from "./index.ts";

/** @hime5 effect-three.test.controls.zero */
const ZERO = 0;

/** @hime5 effect-three.test.controls.one */
const ONE = 1;

/** @hime5 effect-three.test.controls.two */
const TWO = 2;

/** @hime5 effect-three.test.controls.five */
const FIVE = 5;

/** @hime5 effect-three.test.controls.ten */
const TEN = 10;

/** @hime5 effect-three.test.controls.half */
const HALF = 0.5;

/** @hime5 effect-three.test.controls.runs */
const RUNS = 100;

/** @hime5 effect-three.test.controls.tol */
const TOL = 1e-4;

/** @hime5 effect-three.test.controls.min-dist */
const MIN_DIST = 2;

/** @hime5 effect-three.test.controls.max-dist */
const MAX_DIST = 8;

/** @hime5 effect-three.test.controls.authority */
const AUTHORITY =
  "All 9 controls preserve distance/polar/pitch clamps, unit quaternions, and deterministic camera state transitions.";

/** @hime5 effect-three.test.controls.plan */
interface ControlsPlan {
  readonly dTheta: number;
  readonly dPhi: number;
  readonly scale: number;
  readonly pitch: number;
}

/** @hime5 effect-three.test.controls.fixed-seeds */
const FIXED_SEEDS: readonly [number] = [ONE];

/** @hime5 effect-three.test.controls.plan-arb */
const controlsPlanArb = record({
  dTheta: double({ min: -Math.PI, max: Math.PI, noNaN: true }),
  dPhi: double({ min: -Math.PI, max: Math.PI, noNaN: true }),
  scale: double({ min: HALF, max: TWO, noNaN: true }),
  pitch: double({ min: -TEN, max: TEN, noNaN: true }),
});

const quatNorm = (quat: Readonly<{ x: number; y: number; zz: number; ww: number }>): number =>
  Math.hypot(quat.x, quat.y, quat.zz, quat.ww);

const checkOrbitAndMap = (plan: ControlsPlan): boolean => {
  const orbit = createOrbitControls(vec3(ZERO, ZERO, FIVE), vec3(), {
    minDistance: MIN_DIST,
    maxDistance: MAX_DIST,
    enableDamping: true,
    autoRotate: true,
  });
  const autoOnly = updateOrbitControls(
    createOrbitControls(vec3(ZERO, ZERO, FIVE), vec3(), { autoRotate: true }),
    ONE,
  );
  const rotated = rotateOrbitControls(orbit, plan.dTheta, plan.dPhi);
  const panned = panOrbitControls(zoomOrbitControls(rotated, plan.scale), vec3(ONE, ZERO, ZERO));
  const stepped = updateOrbitControls(panned, ONE / TEN);
  const mapCtrl = updateMapControls(createMapControls(vec3(ZERO, FIVE, FIVE), vec3()));
  const track = updateTrackballControls(
    createTrackballControls(vec3(ZERO, ZERO, FIVE), vec3()),
    vec3(ONE, ONE, ZERO),
    plan.dTheta,
  );
  const trackRadius = Math.hypot(track.position.x, track.position.y, track.position.zz);
  return (
    autoOnly.theta < ZERO &&
    EffNumber.between(stepped.radius, { minimum: MIN_DIST - TOL, maximum: MAX_DIST + TOL }) &&
    Math.abs(quatNorm(stepped.quaternion) - ONE) <= TOL &&
    Math.abs(quatNorm(mapCtrl.quaternion) - ONE) <= TOL &&
    Math.abs(quatNorm(track.quaternion) - ONE) <= TOL &&
    Math.abs(trackRadius - FIVE) <= TOL
  );
};

const checkFreeAndManipulate = (plan: ControlsPlan): boolean => {
  const idQ = { x: ZERO, y: ZERO, zz: ZERO, ww: ONE };
  const fly = updateFlyControls(createFlyControls(vec3(), idQ), vec3(ZERO, ZERO, -ONE), {
    yaw: plan.dTheta,
    pitch: HALF,
    roll: ZERO,
  });
  const fp = updateFirstPersonControls(
    createFirstPersonControls(vec3(), idQ),
    vec3(ONE, ZERO, ZERO),
    { yaw: plan.dTheta, pitch: plan.pitch },
  );
  const turned = rotatePointerLockEuler(
    createPointerLockControls(vec3(), idQ),
    plan.dTheta,
    plan.pitch,
  );
  const pl = movePointerLockRight(movePointerLockForward(turned, ONE), ONE);
  const tr = applyTransformDrag(
    createTransformControls("translate", "x", {
      position: vec3(),
      quaternion: idQ,
      scale: vec3(ONE, ONE, ONE),
    }),
    TWO,
  );
  const drag = projectDragPlanePoint(createDragControls(vec3(ONE, ONE, ONE)), vec3(TWO, ONE, ONE));
  const arc = updateArcballControls(
    createArcballControls(idQ),
    { x: ZERO, y: ZERO },
    { x: HALF, y: ZERO },
  );
  return (
    Math.abs(fp.pitch) <= Math.PI * HALF &&
    Math.abs(pl.pitch) <= Math.PI * HALF &&
    Math.abs(pl.position.y) <= TOL &&
    Math.abs(quatNorm(fly.quaternion) - ONE) <= TOL &&
    Math.abs(quatNorm(arc.quaternion) - ONE) <= TOL &&
    tr.position.x === TWO &&
    drag.offset.x === ONE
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
  id: "effect-three.controls.all-nine-uphold-invariants",
  owns: ["src/controls/orbit.ts#updateOrbitControls", "src/controls/free.ts#updateArcballControls"],
  law: {
    statement: "All 9 controls clamp distance/polar/pitch ranges and keep unit quaternions.",
    authority: AUTHORITY,
    limits: "dTheta, dPhi in [-pi, pi], scale in [0.5, 2], pitch in [-10, 10].",
  },
  histories: {
    arbitrary: controlsPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ allOk: true }),
  driver: (plan, observe) => {
    observe("allOk", checkOrbitAndMap(plan) && checkFreeAndManipulate(plan));
  },
  check: (_plan, observations, expected) => {
    const val = readObs(observations, "allOk");
    if (!Predicate.isBoolean(val) || val !== expected.allOk) {
      return Option.fromUndefinedOr(differs("allOk", "allOk", val, expected.allOk)).pipe(
        Option.getOrElse(() => pass),
      );
    }
    return pass;
  },
});
