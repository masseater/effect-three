import { NOTHING, NO_ITEMS } from "@effect-three/numbers";
import {
  tslAmbientOcclusion,
  tslFn,
  tslIf,
  tslIrradiance,
  tslLightColor,
  tslLightDirection,
  tslLightShadow,
  tslOutgoingLight,
  tslUnshadowedLightColor,
  tslVec3,
} from "@effect-three/tsl/tsl";
import { Array as EffArray, Option, Predicate, Record as EffRecord } from "effect";

import type { TslHookInput } from "#/renderer/contract.ts";
import { inlineHook } from "#/renderer/surface-nodes/index.ts";
import type { SurfaceNode } from "#/renderer/surface-nodes/index.ts";
import type { MaterialDescriptor } from "#/types.ts";

import type { LightingModel } from "./contract.ts";
import { isLocalLight, isSpotLight } from "./shading-functions.ts";
import {
  eachLight,
  finishSurface,
  openSurface,
  overBackdrop,
  rotateToView,
} from "./shading-surface.ts";
import type { ShadedLight, ShadingBodySpec, SurfaceState } from "./shading-surface.ts";

type DirectInput = Parameters<LightingModel["direct"]>[0];

type ReflectedLight = ReturnType<LightingModel["direct"]>;

/** @hime5 effect-three.renderer.custom-lighting.plan */
interface LightingPlan {
  readonly direct: Readonly<Record<DirectInput["lightKind"], ReflectedLight>>;
  readonly indirect: ReflectedLight;
  readonly finish: TslHookInput;
}

/** @hime5 effect-three.renderer.custom-lighting.plans */
const PLANS = new WeakMap<LightingModel, LightingPlan>();

const captureReflected = (reflect: () => ReflectedLight): ReflectedLight => {
  let reflected: ReflectedLight = {};
  const captured = tslFn(() => {
    reflected = reflect();
    return reflected.diffuse ?? tslVec3(NOTHING);
  })();
  return { ...reflected, diffuse: captured };
};

const planDirect = (model: LightingModel, lightKind: DirectInput["lightKind"]): ReflectedLight => {
  const input: DirectInput = {
    lightKind,
    lightDirection: tslLightDirection(),
    lightColor: tslLightColor(),
    unshadowedLightColor: tslUnshadowedLightColor(),
    lightShadow: tslLightShadow(),
  };
  return captureReflected(() => model.direct(input));
};

const planLighting = (model: LightingModel): LightingPlan => {
  const irradiance = tslIrradiance();
  const ambientOcclusion = tslAmbientOcclusion();
  return {
    direct: {
      directional: planDirect(model, "directional"),
      point: planDirect(model, "point"),
      spot: planDirect(model, "spot"),
    },
    indirect: captureReflected(() => model.indirect({ irradiance, ambientOcclusion })),
    finish: tslFn(() => model.finish({ outgoingLight: tslOutgoingLight() }))(),
  };
};

const readPlan = (material: MaterialDescriptor): Option.Option<LightingPlan> =>
  material.hooks.lightingModel.pipe(
    Option.map((model) => PLANS.getOrInsertComputed(model, () => planLighting(model))),
  );

const reflectedNodes = (reflected: ReflectedLight): readonly TslHookInput[] => {
  const nodes: TslHookInput[] = [];
  for (const node of [reflected.diffuse, reflected.specular]) {
    if (Predicate.isNotUndefined(node)) {
      nodes.push(node);
    }
  }
  return nodes;
};

export const lightingModelNodes = (
  material: MaterialDescriptor,
): readonly Option.Option<TslHookInput>[] => {
  const plan = readPlan(material);
  if (Option.isNone(plan)) {
    return [];
  }
  const nodes: TslHookInput[] = [];
  for (const reflected of EffRecord.values(plan.value.direct)) {
    nodes.push(...reflectedNodes(reflected));
  }
  nodes.push(...reflectedNodes(plan.value.indirect), plan.value.finish);
  return EffArray.map((node: TslHookInput) => Option.some(node))(nodes);
};

const accumulate = (
  reflected: ReflectedLight,
  targets: Readonly<{ diffuse: SurfaceNode; specular: SurfaceNode }>,
): void => {
  if (Predicate.isNotUndefined(reflected.diffuse)) {
    targets.diffuse.addAssign(inlineHook(reflected.diffuse, "vec3"));
  }
  if (Predicate.isNotUndefined(reflected.specular)) {
    targets.specular.addAssign(inlineHook(reflected.specular, "vec3"));
  }
};

const bindLight = ({ record, direction, color, atten, shadow }: ShadedLight): void => {
  rotateToView(direction).normalize().toVar("tsl_lightDirection");
  color.toVar("tsl_lightColor");
  record.colorInt.xyz.mul(atten).toVar("tsl_unshadowedLightColor");
  shadow.toVar("tsl_lightShadow");
};

const whenReached = (light: ShadedLight, spec: ShadingBodySpec, body: () => void): ShadedLight => {
  if (spec.customLights.length > NO_ITEMS) {
    tslIf(light.atten.greaterThan(NOTHING), body);
    return light;
  }
  body();
  return light;
};

const addDirect = (
  spec: ShadingBodySpec,
  scene: Readonly<{ plan: LightingPlan; state: SurfaceState }>,
  light: ShadedLight,
): void => {
  const { plan, state } = scene;
  const { posType } = light.record;
  const targets = { diffuse: state.directDiffuse, specular: state.directSpecular };
  bindLight(light);
  tslIf(isLocalLight(posType).not(), () => {
    accumulate(plan.direct.directional, targets);
  })
    .ElseIf(isSpotLight(posType), () => {
      accumulate(plan.direct.spot, targets);
    })
    .Else(() => {
      whenReached(light, spec, () => {
        accumulate(plan.direct.point, targets);
      });
    });
};

const settle = (spec: ShadingBodySpec, plan: LightingPlan, state: SurfaceState): void => {
  state.irradiance.toVar("tsl_irradiance");
  state.aoFactor.toVar("tsl_ambientOcclusion");
  const indirect = {
    diffuse: tslVec3(NOTHING).toVar("indirectDiffuse"),
    specular: tslVec3(NOTHING).toVar("indirectSpecular"),
  };
  accumulate(plan.indirect, indirect);
  const diffuse = overBackdrop(spec, state.directDiffuse.add(indirect.diffuse));
  const specular = state.directSpecular.add(indirect.specular);
  diffuse.add(specular).toVar("tsl_outgoingLight");
  finishSurface(inlineHook(plan.finish, "vec3").add(state.emissive));
};

export const shadeCustom = (spec: ShadingBodySpec): void => {
  const plan = readPlan(spec.material);
  if (Option.isSome(plan)) {
    const state = openSurface(spec);
    eachLight(spec, (light) => {
      addDirect(spec, { plan: plan.value, state }, light);
    });
    settle(spec, plan.value, state);
  }
};
