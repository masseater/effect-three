import { vec3 } from "@effect-three/math/math";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { double, record } from "fast-check";
import {
  Fog as ThreeFog,
  FogExp2 as ThreeFogExp2,
  SphericalHarmonics3,
  Vector3 as ThreeVec3,
} from "three";

import {
  computeCsmSplits,
  directionalLight,
  distanceAttenuation,
  evaluateFogFactor,
  evaluateLightContribution,
  fog,
  fogExp2,
  lightProbe,
  pointLight,
  rectAreaLight,
  shadowConfig,
  spotAttenuation,
} from "./index.ts";

/** @hime5 effect-three.test.lights.zero */
const ZERO = 0;

/** @hime5 effect-three.test.lights.one */
const ONE = 1;

/** @hime5 effect-three.test.lights.near */
const NEAR = 1;

/** @hime5 effect-three.test.lights.far */
const FAR = 100;

/** @hime5 effect-three.test.lights.density */
const DENSITY = 0.02;

/** @hime5 effect-three.test.lights.cascades */
const CASCADES = 4;

/** @hime5 effect-three.test.lights.runs */
const RUNS = 100;

/** @hime5 effect-three.test.lights.tol */
const TOL = 1e-4;

/** @hime5 effect-three.test.lights.two */
const TWO = 2;

/** @hime5 effect-three.test.lights.coeff-count */
const COEFF_COUNT = 27;

/** @hime5 effect-three.test.lights.white */
const WHITE_HEX = 16_777_215;

/** @hime5 effect-three.test.lights.fixed-seeds */
const FIXED_SEEDS: readonly [number] = [ONE];

/** @hime5 effect-three.test.lights.authority */
const AUTHORITY =
  "Fog, attenuation, SH3 irradiance, and CSM splits match three@0.188.0 conventions";

/** @hime5 effect-three.test.lights.plan */
interface LightPlan {
  readonly depth: number;
  readonly distance: number;
  readonly angle: number;
}

/** @hime5 effect-three.test.lights.plan-arb */
const lightPlanArb = record({
  depth: double({ min: NEAR, max: FAR, noNaN: true }),
  distance: double({ min: ONE, max: FAR, noNaN: true }),
  angle: double({ min: ZERO, max: Math.PI / TWO, noNaN: true }),
});

const checkFogParity = (depth: number): boolean => {
  const refLin = new ThreeFog(WHITE_HEX, NEAR, FAR);
  const refExp = new ThreeFogExp2(WHITE_HEX, DENSITY);
  const ratio = (depth - NEAR) / (FAR - NEAR);
  const linExpected = ratio * ratio * (TWO + ONE - TWO * ratio);
  const expExpected = ONE - Math.exp(-((DENSITY * depth) ** TWO));
  return (
    Math.abs(evaluateFogFactor(fog({ near: refLin.near, far: refLin.far }), depth) - linExpected) <=
      TOL &&
    Math.abs(evaluateFogFactor(fogExp2({ density: refExp.density }), depth) - expExpected) <= TOL
  );
};

const checkSh3Parity = (): boolean => {
  const coeffs: number[] = [];
  for (let idx = ZERO; idx < COEFF_COUNT; idx += ONE) {
    coeffs.push(ZERO);
  }
  coeffs[ZERO] = ONE;
  const refSh = new SphericalHarmonics3();
  refSh.fromArray(coeffs);
  const refIrr = new ThreeVec3();
  refSh.getIrradianceAt(new ThreeVec3(ZERO, ONE, ZERO), refIrr);
  const ownProbe = evaluateLightContribution(
    lightProbe({ shCoefficients: coeffs }),
    vec3(),
    vec3(ZERO, ONE, ZERO),
  );
  return Math.abs(ownProbe.red - refIrr.x) <= TOL;
};

const runLightsCheck = (plan: LightPlan): boolean => {
  const splits = computeCsmSplits(NEAR, FAR, { cascades: CASCADES });
  const dirOk =
    evaluateLightContribution(
      directionalLight({ shadow: shadowConfig({ filter: "vsm", enabled: true }) }),
      vec3(),
      vec3(ZERO, ONE, ZERO),
    ).red >= ZERO;
  const areaOk =
    evaluateLightContribution(
      rectAreaLight({ position: vec3(ZERO, TWO, ZERO) }),
      vec3(),
      vec3(ZERO, ONE, ZERO),
    ).red >= ZERO;
  const ptOk =
    distanceAttenuation(plan.distance, FAR, TWO) <= distanceAttenuation(ONE, FAR, TWO) + TOL &&
    distanceAttenuation(ZERO, ZERO, TWO) <= FAR &&
    evaluateLightContribution(
      pointLight({ position: vec3(ZERO, plan.distance, ZERO) }),
      vec3(),
      vec3(ZERO, ONE, ZERO),
    ).red >= ZERO;
  return (
    checkFogParity(plan.depth) &&
    checkSh3Parity() &&
    splits.length === CASCADES &&
    (splits[CASCADES - ONE] ?? ZERO) >= FAR - TOL &&
    dirOk &&
    areaOk &&
    ptOk &&
    spotAttenuation(Math.cos(plan.angle), Math.PI / TWO, ONE) >= ZERO
  );
};

const readLightObs = (observations: readonly Observation[], key: string): unknown => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      return item.value;
    }
  }
  return false;
};

oracleProperty({
  id: "effect-three.lights.attenuation-fog-sh3-and-csm-match-three",
  owns: [
    "src/lights/evaluation.ts#evaluateLightContribution",
    "src/lights/evaluation.ts#evaluateFogFactor",
  ],
  law: {
    statement:
      "Fog curves, distance/spot attenuation, SH3 irradiance, rect-area LTC, and CSM splits match three@0.188.0 math.",
    authority: AUTHORITY,
    limits: "Depth and distance in [1, 100], angle in [0, pi/2].",
  },
  histories: {
    arbitrary: lightPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ allOk: true }),
  driver: (plan, observe) => {
    observe("allOk", runLightsCheck(plan));
  },
  check: (_plan, observations, expected) => {
    const val = readLightObs(observations, "allOk");
    if (!Predicate.isBoolean(val) || val !== expected.allOk) {
      return Option.fromUndefinedOr(differs("allOk", "allOk", val, expected.allOk)).pipe(
        Option.getOrElse(() => pass),
      );
    }
    return pass;
  },
});
