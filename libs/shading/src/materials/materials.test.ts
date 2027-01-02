import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { double, record } from "fast-check";
import { MeshPhysicalMaterial } from "three";

import { nodeMaterial, physicalMaterial, withNodeHooks } from "./descriptors.ts";
import { sampleDfgLut } from "./dfg-lut.ts";
import {
  anisotropicGgxD,
  clearcoatLobe,
  evaluatePbrBrdf,
  fresnelSchlick,
  ggxDistribution,
  iridescenceFresnel,
  sheenCharlieD,
  sheenNeubeltV,
  smithGgxCorrelated,
  transmissionAttenuation,
  transmissionAttenuationRgb,
} from "./pbr.ts";

/** @hime5 effect-three.test.materials.nothing */
const NOTHING = 0;

/** @hime5 effect-three.test.materials.step */
const STEP = 1;

/** @hime5 effect-three.test.materials.whole */
const WHOLE = 1;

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
const FIXED_SEEDS: readonly [number] = [WHOLE];

/** @hime5 effect-three.test.materials.plan-arb */
const matPlanArb = record({
  nDotH: double({ min: MIN_DOT, max: 1, noNaN: true }),
  nDotV: double({ min: MIN_DOT, max: 1, noNaN: true }),
  nDotL: double({ min: MIN_DOT, max: 1, noNaN: true }),
  roughness: double({ min: MIN_ROUGH, max: 1, noNaN: true }),
  metalness: double({ min: 0, max: 1, noNaN: true }),
});

const checkLobesNonNegative = (plan: MaterialPlan): boolean =>
  ggxDistribution(plan.nDotH, plan.roughness) >= NOTHING &&
  anisotropicGgxD({ tDotH: 0, bDotH: 0, nDotH: plan.nDotH }, plan.roughness, plan.roughness) >=
    NOTHING &&
  smithGgxCorrelated(plan.nDotV, plan.nDotL, plan.roughness) >= NOTHING &&
  sheenCharlieD(plan.nDotH, plan.roughness) >= NOTHING &&
  sheenNeubeltV(plan.nDotV, plan.nDotL) >= NOTHING &&
  clearcoatLobe(
    { nDotH: plan.nDotH, nDotV: plan.nDotV, nDotL: plan.nDotL },
    WHOLE,
    plan.roughness,
  ) >= NOTHING &&
  iridescenceFresnel(plan.nDotV, IOR, WHOLE).red >= NOTHING &&
  transmissionAttenuation(WHOLE, WHOLE) <= WHOLE &&
  transmissionAttenuationRgb(WHOLE, Number.POSITIVE_INFINITY, { red: 0, green: 0, blue: 1 }).red ===
    WHOLE;

const runMaterialCheck = (plan: MaterialPlan): boolean => {
  const refMat = new MeshPhysicalMaterial();
  const hooked = withNodeHooks(nodeMaterial(), {
    castShadowNode: Option.some("shadowOut"),
    backdropNode: Option.some("backdropOut"),
  });
  const fGrazing = fresnelSchlick(NOTHING, { red: 0, green: 0, blue: 0 });
  const dfg = sampleDfgLut(plan.nDotV, plan.roughness);
  const brdf = evaluatePbrBrdf(
    { nDotH: plan.nDotH, nDotV: plan.nDotV, nDotL: plan.nDotL },
    { red: 1, green: 1, blue: 1 },
    { roughness: plan.roughness, metalness: plan.metalness },
  );
  return (
    Math.abs(refMat.ior - physicalMaterial().ior) <= TOL &&
    Math.abs(refMat.sheenRoughness - physicalMaterial().sheenRoughness) <= TOL &&
    Option.isSome(hooked.hooks.castShadowNode) &&
    Option.isSome(hooked.hooks.backdropNode) &&
    Math.abs(fGrazing.red - STEP) <= TOL &&
    dfg.scale >= NOTHING &&
    dfg.bias >= NOTHING &&
    brdf.red >= NOTHING &&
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
