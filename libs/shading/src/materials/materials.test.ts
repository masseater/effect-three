import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { double, record } from "fast-check";
import { MeshPhysicalMaterial } from "three";

import {
  anisotropicGgxD,
  clearcoatLobe,
  evaluatePbrBrdf,
  fresnelSchlick,
  ggxDistribution,
  iridescenceFresnel,
  nodeMaterial,
  physicalMaterial,
  sampleDfgLut,
  sheenCharlieD,
  sheenNeubeltV,
  smithGgxCorrelated,
  transmissionAttenuation,
  transmissionAttenuationRgb,
  withNodeHooks,
} from "./index.ts";

/** @hime5 effect-three.test.materials.zero */
const ZERO = 0;

/** @hime5 effect-three.test.materials.one */
const ONE = 1;

/** @hime5 effect-three.test.materials.min-rough */
const MIN_ROUGH = 0.05;

/** @hime5 effect-three.test.materials.min-dot */
const MIN_DOT = 0.05;

/** @hime5 effect-three.test.materials.runs */
const RUNS = 100;

/** @hime5 effect-three.test.materials.tol */
const TOL = 1e-5;

/** @hime5 effect-three.test.materials.ior */
const IOR = 1.5;

/** @hime5 effect-three.test.materials.authority */
const AUTHORITY =
  "PBR BSDF lobes stay non-negative, Fresnel reaches 1 at grazing angle, and material defaults match three@0.188.0";

/** @hime5 effect-three.test.materials.plan */
interface MaterialPlan {
  readonly nDotH: number;
  readonly nDotV: number;
  readonly nDotL: number;
  readonly roughness: number;
  readonly metalness: number;
}

/** @hime5 effect-three.test.materials.fixed-seeds */
const FIXED_SEEDS: readonly [number] = [ONE];

/** @hime5 effect-three.test.materials.plan-arb */
const matPlanArb = record({
  nDotH: double({ min: MIN_DOT, max: ONE, noNaN: true }),
  nDotV: double({ min: MIN_DOT, max: ONE, noNaN: true }),
  nDotL: double({ min: MIN_DOT, max: ONE, noNaN: true }),
  roughness: double({ min: MIN_ROUGH, max: ONE, noNaN: true }),
  metalness: double({ min: ZERO, max: ONE, noNaN: true }),
});

const checkLobesNonNegative = (plan: MaterialPlan): boolean =>
  ggxDistribution(plan.nDotH, plan.roughness) >= ZERO &&
  anisotropicGgxD(
    { tDotH: ZERO, bDotH: ZERO, nDotH: plan.nDotH },
    plan.roughness,
    plan.roughness,
  ) >= ZERO &&
  smithGgxCorrelated(plan.nDotV, plan.nDotL, plan.roughness) >= ZERO &&
  sheenCharlieD(plan.nDotH, plan.roughness) >= ZERO &&
  sheenNeubeltV(plan.nDotV, plan.nDotL) >= ZERO &&
  clearcoatLobe({ nDotH: plan.nDotH, nDotV: plan.nDotV, nDotL: plan.nDotL }, ONE, plan.roughness) >=
    ZERO &&
  iridescenceFresnel(plan.nDotV, IOR, ONE).red >= ZERO &&
  transmissionAttenuation(ONE, ONE) <= ONE &&
  transmissionAttenuationRgb(ONE, Number.POSITIVE_INFINITY, { red: ZERO, green: ZERO, blue: ONE })
    .red === ONE;

const runMaterialCheck = (plan: MaterialPlan): boolean => {
  const refMat = new MeshPhysicalMaterial();
  const hooked = withNodeHooks(nodeMaterial(), {
    castShadowNode: Option.some("shadowOut"),
    backdropNode: Option.some("backdropOut"),
  });
  const fGrazing = fresnelSchlick(ZERO, { red: ZERO, green: ZERO, blue: ZERO });
  const dfg = sampleDfgLut(plan.nDotV, plan.roughness);
  const brdf = evaluatePbrBrdf(
    { nDotH: plan.nDotH, nDotV: plan.nDotV, nDotL: plan.nDotL },
    { red: ONE, green: ONE, blue: ONE },
    { roughness: plan.roughness, metalness: plan.metalness },
  );
  return (
    Math.abs(refMat.ior - physicalMaterial().ior) <= TOL &&
    Math.abs(refMat.sheenRoughness - physicalMaterial().sheenRoughness) <= TOL &&
    Option.isSome(hooked.hooks.castShadowNode) &&
    Option.isSome(hooked.hooks.backdropNode) &&
    Math.abs(fGrazing.red - ONE) <= TOL &&
    dfg.scale >= ZERO &&
    dfg.bias >= ZERO &&
    brdf.red >= ZERO &&
    checkLobesNonNegative(plan)
  );
};

const readMatObs = (observations: readonly Observation[], key: string): unknown => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      return item.value;
    }
  }
  return false;
};

oracleProperty({
  id: "effect-three.materials.pbr-bsdf-and-defaults-match-three",
  owns: ["src/materials/pbr.ts#evaluatePbrBrdf", "src/materials/descriptors.ts#physicalMaterial"],
  law: {
    statement:
      "All PBR BSDF lobes are non-negative, grazing Fresnel equals 1, NodeMaterial preserves hooks, and Physical defaults match three@0.188.0.",
    authority: AUTHORITY,
    limits: "Dot products and roughness bounded to [0.05, 1].",
  },
  histories: {
    arbitrary: matPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ allOk: true }),
  driver: (plan, observe) => {
    observe("allOk", runMaterialCheck(plan));
  },
  check: (_plan, observations, expected) => {
    const val = readMatObs(observations, "allOk");
    if (!Predicate.isBoolean(val) || val !== expected.allOk) {
      return Option.fromUndefinedOr(differs("allOk", "allOk", val, expected.allOk)).pipe(
        Option.getOrElse(() => pass),
      );
    }
    return pass;
  },
});
