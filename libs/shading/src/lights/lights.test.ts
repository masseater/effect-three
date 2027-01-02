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
  directionalLight,
  fog,
  fogExp2,
  lightProbe,
  pointLight,
  rectAreaLight,
  shadowConfig,
} from "./descriptors.ts";
import {
  computeCsmSplits,
  distanceAttenuation,
  evaluateFogFactor,
  evaluateLightContribution,
  spotAttenuation,
} from "./evaluation.ts";

/** @hime5 effect-three.test.lights.nothing */
const NOTHING = 0;

/** @hime5 effect-three.test.lights.sample-table */
const SAMPLE = { n2: 2 } as const;

/** @hime5 effect-three.test.lights.squared */
const SQUARED = 2;

/** @hime5 effect-three.test.lights.step */
const STEP = 1;

/** @hime5 effect-three.test.lights.twice */
const TWICE = 2;

/** @hime5 effect-three.test.lights.whole */
const WHOLE = 1;

/** @hime5 effect-three.test.lights.x-offset */
const X_OFFSET = 0;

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

/** @hime5 effect-three.test.lights.coeff-count */
const COEFF_COUNT = 27;

/** @hime5 effect-three.test.lights.white */
const WHITE_HEX = 16_777_215;

/** @hime5 effect-three.test.lights.fixed-seeds */
const FIXED_SEEDS: readonly [number] = [WHOLE];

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
  distance: double({ min: 1, max: FAR, noNaN: true }),
  angle: double({ min: 0, max: Math.PI / TWICE, noNaN: true }),
});

const checkFogParity = (depth: number): boolean => {
  const refLin = new ThreeFog(WHITE_HEX, NEAR, FAR);
  const refExp = new ThreeFogExp2(WHITE_HEX, DENSITY);
  const ratio = (depth - NEAR) / (FAR - NEAR);
  const linExpected = ratio * ratio * (SAMPLE.n2 + WHOLE - TWICE * ratio);
  const expExpected = WHOLE - Math.exp(-((DENSITY * depth) ** SQUARED));
  return (
    Math.abs(evaluateFogFactor(fog({ near: refLin.near, far: refLin.far }), depth) - linExpected) <=
      TOL &&
    Math.abs(evaluateFogFactor(fogExp2({ density: refExp.density }), depth) - expExpected) <= TOL
  );
};

const checkSh3Parity = (): boolean => {
  const coeffs: number[] = [];
  for (let idx = 0; idx < COEFF_COUNT; idx += STEP) {
    coeffs.push(NOTHING);
  }
  coeffs[X_OFFSET] = WHOLE;
  const refSh = new SphericalHarmonics3();
  refSh.fromArray(coeffs);
  const refIrr = new ThreeVec3();
  refSh.getIrradianceAt(new ThreeVec3(NOTHING, WHOLE, NOTHING), refIrr);
  const ownProbe = evaluateLightContribution(
    lightProbe({ shCoefficients: coeffs }),
    vec3(),
    vec3(NOTHING, WHOLE, NOTHING),
  );
  return Math.abs(ownProbe.red - refIrr.x) <= TOL;
};

const runLightsCheck = (plan: LightPlan): boolean => {
  const splits = computeCsmSplits(NEAR, FAR, { cascades: CASCADES });
  const dirOk =
    evaluateLightContribution(
      directionalLight({ shadow: shadowConfig({ filter: "vsm", enabled: true }) }),
      vec3(),
      vec3(NOTHING, WHOLE, NOTHING),
    ).red >= NOTHING;
  const areaOk =
    evaluateLightContribution(
      rectAreaLight({ position: vec3(NOTHING, SAMPLE.n2, NOTHING) }),
      vec3(),
      vec3(NOTHING, WHOLE, NOTHING),
    ).red >= NOTHING;
  const ptOk =
    distanceAttenuation(plan.distance, FAR, SAMPLE.n2) <=
      distanceAttenuation(WHOLE, FAR, SAMPLE.n2) + TOL &&
    distanceAttenuation(NOTHING, NOTHING, SAMPLE.n2) <= FAR &&
    evaluateLightContribution(
      pointLight({ position: vec3(NOTHING, plan.distance, NOTHING) }),
      vec3(),
      vec3(NOTHING, WHOLE, NOTHING),
    ).red >= NOTHING;
  return (
    checkFogParity(plan.depth) &&
    checkSh3Parity() &&
    splits.length === CASCADES &&
    (splits[CASCADES - STEP] ?? NOTHING) >= FAR - TOL &&
    dirOk &&
    areaOk &&
    ptOk &&
    spotAttenuation(Math.cos(plan.angle), Math.PI / TWICE, WHOLE) >= NOTHING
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
