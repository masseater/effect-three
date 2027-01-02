import { floatNode, tslFloat, tslVec3 } from "@effect-three/tsl/tsl";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { double, integer, record } from "fast-check";

import type { TslHookInput } from "#/types.ts";

import type { DirectionalShadowCasterHandle } from "./handles.ts";
import { createDirectionalShadowCaster } from "./handles.ts";
import { createCustomPointLight } from "./point-handle.ts";
import type { CustomPointLightHandle } from "./point-handle.ts";

/** @hime5 effect-three.test.light-handles.nothing */
const NOTHING = 0;

/** @hime5 effect-three.test.light-handles.physical-decay */
const PHYSICAL_DECAY = 2;

/** @hime5 effect-three.test.light-handles.sample-table */
const SAMPLE = { half: 0.5, n2: 2, n5: 5, n10: 10 } as const;

/** @hime5 effect-three.test.light-handles.squared */
const SQUARED = 2;

/** @hime5 effect-three.test.light-handles.step */
const STEP = 1;

/** @hime5 effect-three.test.light-handles.twice */
const TWICE = 2;

/** @hime5 effect-three.test.light-handles.whole */
const WHOLE = 1;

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
const FIXED_SEEDS: readonly [number] = [WHOLE];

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
  span: double({ min: 5, max: POINT_REACH, noNaN: true }),
  layer: integer({ min: 0, max: MAX_LAYER }),
  intensity: double({ min: 0, max: 10, noNaN: true }),
});

const mutateClonedCaster = (
  orig: Readonly<Pick<DirectionalShadowCasterHandle, "clone">>,
  nextLayer: number,
): boolean => {
  const cloned = orig.clone();
  cloned.layer = nextLayer;
  cloned.setSpan(SAMPLE.n5);
  cloned.dispose();
  return cloned.disposed && cloned.frustum.maxX === SAMPLE.n5;
};

const verifyShadowCasterHandle = (plan: LightHandlePlan): boolean => {
  const mapDim = SQUARED ** plan.mapPow;
  const caster = createDirectionalShadowCaster({
    id: "sun-still",
    layer: plan.layer,
    mapSize: mapDim,
    autoUpdate: false,
    shadowNode: floatNode(WHOLE),
    setupShadowCoord: () => tslVec3(NOTHING, WHOLE, NOTHING),
    setupShadowFilter: (ctx) => tslFloat(ctx.shadowCoord.zz),
  });
  caster.setSpan(plan.span);
  caster.setFrustum({ nearPlane: 1, farPlane: FAR_CLIP });
  caster.setMapSize(mapDim, mapDim / TWICE);
  const versionAfterChanges = caster.version;
  caster.consumeUpdate();
  const cloneOk = mutateClonedCaster(caster, plan.layer + STEP);
  const desc = caster.toDescriptor();
  return (
    caster.frustum.minX === -plan.span &&
    caster.frustum.maxX === plan.span &&
    caster.frustum.nearPlane === WHOLE &&
    caster.frustum.farPlane === FAR_CLIP &&
    caster.mapSize.width === mapDim &&
    caster.mapSize.height === mapDim / TWICE &&
    !caster.autoUpdate &&
    !caster.needsUpdate &&
    versionAfterChanges === SAMPLE.n2 + WHOLE &&
    caster.layer === plan.layer &&
    !caster.disposed &&
    cloneOk &&
    desc.shadow.enabled &&
    desc.shadow.filter === "pcf" &&
    Option.isSome(desc.shadow.shadowNode) &&
    desc.shadow.mapSize.width === mapDim &&
    desc.shadow.frustum.farPlane === FAR_CLIP
  );
};

const mutateClonedPointLight = (orig: Readonly<Pick<CustomPointLightHandle, "clone">>): boolean => {
  const cloned = orig.clone();
  cloned.setColor(NOTHING, NOTHING, WHOLE);
  cloned.setPosition(NOTHING, NOTHING, NOTHING);
  cloned.dispose();
  return cloned.disposed && cloned.color.blue === WHOLE;
};

const verifyCustomPointLightHandle = (plan: LightHandlePlan): boolean => {
  const light = createCustomPointLight({
    id: "combat-flash",
    intensity: plan.intensity,
    distance: POINT_REACH,
    decay: PHYSICAL_DECAY,
    rangeNode: floatNode(POINT_REACH * POINT_REACH),
    attenuationNode: floatNode(SAMPLE.half),
    setupLight: (ctx): TslHookInput => ctx.lightVector,
  });
  light.setColor(WHOLE, SAMPLE.half, NOTHING);
  light.setPosition(SAMPLE.n10, SAMPLE.n5, -SAMPLE.n10);
  light.intensity = plan.intensity + STEP;
  const desc = light.toDescriptor();
  const cloneOk = mutateClonedPointLight(light);
  const setupOk =
    Predicate.isNotUndefined(light.setupLight) &&
    light.setupLight({ lightVector: "lightVec" }) === "lightVec";
  return (
    light.intensity === plan.intensity + STEP &&
    light.color.green === SAMPLE.half &&
    light.position.zz === -SAMPLE.n10 &&
    desc.intensity === plan.intensity + STEP &&
    desc.color.red === WHOLE &&
    desc.position.x === SAMPLE.n10 &&
    desc.distance === POINT_REACH &&
    Predicate.isNotUndefined(light.rangeNode) &&
    Predicate.isNotUndefined(light.attenuationNode) &&
    setupOk &&
    !light.disposed &&
    cloneOk
  );
};

const verifyLightDefaultBranches = (): boolean => {
  const basicCaster = createDirectionalShadowCaster({ filter: "basic", bias: 0.5 });
  basicCaster.setMapSize(SQUARED ** MIN_MAP_POW);
  const defaultCaster = createDirectionalShadowCaster();
  const basicDesc = basicCaster.toDescriptor();
  const rangedPoint = createCustomPointLight({
    rangeSquared: SAMPLE.n10 * SAMPLE.n10,
    intensity: 0,
  });
  const idlePoint = createCustomPointLight({ intensity: 0, distance: POINT_REACH });
  return (
    basicDesc.shadow.filter === "basic" &&
    basicDesc.shadow.bias === SAMPLE.half &&
    basicDesc.shadow.mapSize.height === SQUARED ** MIN_MAP_POW &&
    defaultCaster.toDescriptor().shadow.filter === "pcf" &&
    defaultCaster.toDescriptor().shadow.bias === NOTHING &&
    rangedPoint.rangeSquared === SAMPLE.n10 * SAMPLE.n10 &&
    rangedPoint.toDescriptor().distance === SAMPLE.n10 &&
    idlePoint.rangeSquared === NOTHING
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
