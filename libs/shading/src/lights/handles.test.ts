import { floatNode, vec3Node } from "@effect-three/tsl/tsl";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { double, integer, record } from "fast-check";

import type { TslHookInput } from "#/types.ts";

import type { DirectionalShadowCasterHandle } from "./handles.ts";
import { createCustomPointLight, createDirectionalShadowCaster } from "./index.ts";
import type { CustomPointLightHandle } from "./point-handle.ts";

/** @hime5 effect-three.test.light-handles.zero */
const ZERO = 0;

/** @hime5 effect-three.test.light-handles.one */
const ONE = 1;

/** @hime5 effect-three.test.light-handles.two */
const TWO = 2;

/** @hime5 effect-three.test.light-handles.five */
const FIVE = 5;

/** @hime5 effect-three.test.light-handles.ten */
const TEN = 10;

/** @hime5 effect-three.test.light-handles.half */
const HALF = 0.5;

/** @hime5 effect-three.test.light-handles.runs */
const RUNS = 100;

/** @hime5 effect-three.test.light-handles.min-map */
const MIN_MAP_POW = 6;

/** @hime5 effect-three.test.light-handles.max-map */
const MAX_MAP_POW = 11;

/** @hime5 effect-three.test.light-handles.max-layer */
const MAX_LAYER = 8;

/** @hime5 effect-three.test.light-handles.reach */
const POINT_REACH = 130;

/** @hime5 effect-three.test.light-handles.far-clip */
const FAR_CLIP = 250;

/** @hime5 effect-three.test.light-handles.fixed-seeds */
const FIXED_SEEDS: readonly [number] = [ONE];

/** @hime5 effect-three.test.light-handles.authority */
const AUTHORITY =
  "Directional shadow caster and custom point light handles maintain ortho frustum, layer, mapSize, TSL hooks, update lifecycle, and isolated cloning";

/** @hime5 effect-three.test.light-handles.plan */
interface LightHandlePlan {
  readonly mapPow: number;
  readonly span: number;
  readonly layer: number;
  readonly intensity: number;
}

/** @hime5 effect-three.test.light-handles.plan-arb */
const lightHandleArb = record({
  mapPow: integer({ min: MIN_MAP_POW, max: MAX_MAP_POW }),
  span: double({ min: FIVE, max: POINT_REACH, noNaN: true }),
  layer: integer({ min: ZERO, max: MAX_LAYER }),
  intensity: double({ min: ZERO, max: TEN, noNaN: true }),
});

const mutateClonedCaster = (
  orig: Readonly<Pick<DirectionalShadowCasterHandle, "clone">>,
  nextLayer: number,
): boolean => {
  const cloned = orig.clone();
  cloned.layer = nextLayer;
  cloned.setSpan(FIVE);
  cloned.dispose();
  return cloned.disposed && cloned.frustum.maxX === FIVE;
};

const verifyShadowCasterHandle = (plan: LightHandlePlan): boolean => {
  const mapDim = TWO ** plan.mapPow;
  const caster = createDirectionalShadowCaster({
    id: "sun-still",
    layer: plan.layer,
    mapSize: mapDim,
    autoUpdate: false,
    shadowNode: floatNode(ONE),
    setupShadowCoord: (): TslHookInput => vec3Node(ZERO, ONE, ZERO),
    setupShadowFilter: (ctx): TslHookInput => ctx.shadowCoord,
  });
  caster.setSpan(plan.span);
  caster.setFrustum({ nearPlane: ONE, farPlane: FAR_CLIP });
  caster.setMapSize(mapDim, mapDim / TWO);
  const versionAfterChanges = caster.version;
  caster.consumeUpdate();
  const cloneOk = mutateClonedCaster(caster, plan.layer + ONE);
  const desc = caster.toDescriptor();
  return (
    caster.frustum.minX === -plan.span &&
    caster.frustum.maxX === plan.span &&
    caster.frustum.nearPlane === ONE &&
    caster.frustum.farPlane === FAR_CLIP &&
    caster.mapSize.width === mapDim &&
    caster.mapSize.height === mapDim / TWO &&
    !caster.autoUpdate &&
    !caster.needsUpdate &&
    versionAfterChanges === TWO + ONE &&
    caster.layer === plan.layer &&
    !caster.disposed &&
    cloneOk &&
    desc.shadow.enabled &&
    desc.shadow.filter === "custom" &&
    Option.isSome(desc.shadow.shadowNode) &&
    desc.shadow.mapSize === mapDim &&
    desc.shadow.far === FAR_CLIP
  );
};

const mutateClonedPointLight = (orig: Readonly<Pick<CustomPointLightHandle, "clone">>): boolean => {
  const cloned = orig.clone();
  cloned.setColor(ZERO, ZERO, ONE);
  cloned.setPosition(ZERO, ZERO, ZERO);
  cloned.dispose();
  return cloned.disposed && cloned.color.blue === ONE;
};

const verifyCustomPointLightHandle = (plan: LightHandlePlan): boolean => {
  const light = createCustomPointLight({
    id: "combat-flash",
    intensity: plan.intensity,
    distance: POINT_REACH,
    decay: TWO,
    rangeNode: floatNode(POINT_REACH * POINT_REACH),
    attenuationNode: floatNode(HALF),
    setupLight: (ctx): TslHookInput => ctx.lightVector,
  });
  light.setColor(ONE, HALF, ZERO);
  light.setPosition(TEN, FIVE, -TEN);
  light.intensity = plan.intensity + ONE;
  const desc = light.toDescriptor();
  const cloneOk = mutateClonedPointLight(light);
  const setupOk =
    Predicate.isNotUndefined(light.setupLight) &&
    light.setupLight({ lightVector: "lightVec" }) === "lightVec";
  return (
    light.intensity === plan.intensity + ONE &&
    light.color.green === HALF &&
    light.position.zz === -TEN &&
    desc.intensity === plan.intensity + ONE &&
    desc.color.red === ONE &&
    desc.position.x === TEN &&
    desc.distance === POINT_REACH &&
    Predicate.isNotUndefined(light.rangeNode) &&
    Predicate.isNotUndefined(light.attenuationNode) &&
    setupOk &&
    !light.disposed &&
    cloneOk
  );
};

const verifyLightDefaultBranches = (): boolean => {
  const plainCaster = createDirectionalShadowCaster({ filter: "pcf" });
  plainCaster.setMapSize(TWO ** MIN_MAP_POW);
  const defaultCaster = createDirectionalShadowCaster();
  const hookedCaster = createDirectionalShadowCaster({
    depthBiasLift: HALF / TEN,
    normalOffsetSwell: HALF,
    softness: TWO,
    setupShadowCoord: (): TslHookInput => vec3Node(ZERO, ONE, ZERO),
  });
  const hookedDesc = hookedCaster.toDescriptor();
  const rangedPoint = createCustomPointLight({ rangeSquared: TEN * TEN, intensity: ZERO });
  const idlePoint = createCustomPointLight({ intensity: ZERO, distance: POINT_REACH });
  return (
    plainCaster.toDescriptor().shadow.filter === "pcf" &&
    defaultCaster.toDescriptor().shadow.filter === "pcf-soft" &&
    hookedDesc.shadow.filter === "custom" &&
    hookedDesc.shadow.bias === HALF / TEN &&
    hookedDesc.shadow.normalBias === HALF &&
    hookedDesc.shadow.radius === TWO &&
    rangedPoint.rangeSquared === TEN * TEN &&
    rangedPoint.toDescriptor().distance === TEN &&
    idlePoint.rangeSquared === ZERO
  );
};

const pickLightHandleObs = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return false;
};

oracleProperty({
  id: "effect-three.lights.shadow-caster-and-custom-point-light-handles",
  owns: [
    "src/lights/handles.ts#createDirectionalShadowCaster",
    "src/lights/point-handle.ts#createCustomPointLight",
  ],
  law: {
    statement:
      "Directional shadow casters and custom point lights preserve frustum, layer, mapSize, TSL filter/attenuation hooks, update flags, and isolated cloning.",
    authority: AUTHORITY,
    limits: "Map sizes 64..2048, spans 5..130, layers 0..8, intensity 0..10.",
  },
  histories: {
    arbitrary: lightHandleArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ ok: true }),
  driver: (plan, observe) => {
    observe(
      "ok",
      verifyShadowCasterHandle(plan) &&
        verifyCustomPointLightHandle(plan) &&
        verifyLightDefaultBranches(),
    );
  },
  check: (_plan, observations, expected) => {
    const val = pickLightHandleObs(observations, "ok");
    if (!Predicate.isBoolean(val) || val !== expected.ok) {
      return Option.fromUndefinedOr(differs("ok", "ok", val, expected.ok)).pipe(
        Option.getOrElse(() => pass),
      );
    }
    return pass;
  },
});
