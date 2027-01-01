import { NEG_ONE } from "@effect-three/core/numbers";
import { syncShadowMap, tslShadow } from "@effect-three/shading/lights";
import { Array as EffArray, Function as EffFunction, Option } from "effect";

import type {
  CameraState,
  DirectionalShadowCasterHandle,
  LightDescriptor,
  LightInput,
  Mat4,
  RenderTargetHandle,
  TslHookInput,
} from "#/types.ts";

import type { RendererRuntimeState } from "./renderer-runtime-state.ts";
import { normalizeCameraInput } from "./scene-collect.ts";
import { isDirectLightKind, MAX_SCENE_LIGHTS, shouldRunShadowPass } from "./scene-lights.ts";
import type { SceneRenderInput } from "./scene-types.ts";
import {
  layerMaskFor,
  normalizeLightInput,
  shadowCameraOf,
  shadowProjectionOf,
  toShadowMatrix,
} from "./shadow-camera.ts";
import type { CustomLightNodeEntry } from "./shadow-light-hooks.ts";

type ShadowMap = DirectionalShadowCasterHandle["shadowMap"];

/** @hime5 effect-three.renderer.shadow-pass.entry */
export interface ShadowPassEntry {
  readonly viewProjection: Mat4;
  readonly shadowCamera: CameraState;
  readonly shadowMap: ShadowMap;
  readonly layerMask: number;
  readonly lightSlot: number;
  readonly renderTarget: RenderTargetHandle;
  readonly needsRender: boolean;
  readonly markRendered: () => void;
}

/** @hime5 effect-three.renderer.shadow-pass.plan */
export interface ShadowPlan {
  readonly entries: readonly ShadowPassEntry[];
  readonly lightNodes: readonly CustomLightNodeEntry[];
}

const isCasterHandle = (light: LightInput): light is DirectionalShadowCasterHandle =>
  "consumeUpdate" in light;

/** @hime5 effect-three.renderer.shadow-pass.planner */
interface ShadowPlanner {
  readonly state: RendererRuntimeState;
  readonly viewMask: number;
}

const planEntry = (
  planner: ShadowPlanner,
  light: LightDescriptor,
  spec: Readonly<{ shadowMap: ShadowMap; lightSlot: number }>,
): Omit<ShadowPassEntry, "markRendered"> => {
  const { shadowMap, lightSlot } = spec;
  syncShadowMap(shadowMap, light.shadow);
  const shadowCamera = shadowCameraOf(light);
  shadowMap.matrix.value = toShadowMatrix(shadowCamera);
  const { renderTarget, isFresh } = planner.state.shadowTargets.targetFor(shadowMap);
  return {
    viewProjection: shadowProjectionOf(shadowCamera),
    shadowCamera,
    shadowMap,
    layerMask: layerMaskFor(planner.viewMask, light.shadow.layer),
    lightSlot,
    renderTarget,
    needsRender: isFresh,
  };
};

const planCaster = (
  planner: ShadowPlanner,
  caster: DirectionalShadowCasterHandle,
  lightSlot: number,
): ShadowPassEntry => {
  const { shadowMap } = caster;
  const entry = planEntry(planner, caster.toDescriptor(), { shadowMap, lightSlot });
  return {
    ...entry,
    needsRender: entry.needsRender || caster.autoUpdate || caster.needsUpdate,
    markRendered: (): void => {
      caster.consumeUpdate();
    },
  };
};

/** @hime5 effect-three.renderer.shadow-pass.planned-light */
interface PlannedLight {
  readonly node: TslHookInput;
  readonly entry: Option.Option<ShadowPassEntry>;
}

const planDescriptor = (
  planner: ShadowPlanner,
  light: LightDescriptor,
  slot: number,
): PlannedLight => {
  const { shadow } = light;
  if (Option.isSome(shadow.shadowNode)) {
    return { node: shadow.shadowNode.value, entry: Option.none() };
  }
  const shadowMap = planner.state.shadowTargets.mapForSlot(slot, light.id);
  const entry = planEntry(planner, light, { shadowMap, lightSlot: slot });
  return {
    node: tslShadow({ shadowMap, filter: shadow.filter }),
    entry: Option.some({ ...entry, needsRender: true, markRendered: EffFunction.constVoid }),
  };
};

const planLight = (
  planner: ShadowPlanner,
  light: LightInput,
  slot: number,
): Option.Option<PlannedLight> => {
  const descriptor = normalizeLightInput(light);
  if (!descriptor.shadow.enabled || descriptor.kind === "point") {
    return Option.none();
  }
  if (!isCasterHandle(light)) {
    return Option.some(planDescriptor(planner, descriptor, slot));
  }
  if (light.disposed) {
    return Option.none();
  }
  return Option.some({
    node: light.shadowNode ?? tslShadow(light),
    entry: Option.some(planCaster(planner, light, slot)),
  });
};

const planLights = (
  planner: ShadowPlanner,
  lights: readonly LightInput[],
): Readonly<{ entries: readonly ShadowPassEntry[]; lightNodes: ShadowPlan["lightNodes"] }> => {
  const entries: ShadowPassEntry[] = [];
  const lightNodes: CustomLightNodeEntry[] = [];
  const direct = EffArray.filter<LightInput>((light) => isDirectLightKind(light.kind))(lights);
  for (const [slot, light] of EffArray.take(direct, MAX_SCENE_LIGHTS).entries()) {
    const planned = planLight(planner, light, slot);
    if (Option.isSome(planned)) {
      lightNodes.push({ slot, node: planned.value.node });
      entries.push(...Option.toArray(planned.value.entry));
    }
  }
  return { entries, lightNodes };
};

export const planShadows = (state: RendererRuntimeState, input: SceneRenderInput): ShadowPlan => {
  if (!shouldRunShadowPass(state, input)) {
    return { entries: [], lightNodes: [] };
  }
  state.shadowTargets.releaseDisposed();
  const viewMask = normalizeCameraInput(input.camera, input.cameraLayers).layersMask;
  const planner = { state, viewMask };
  const { entries, lightNodes } = planLights(planner, input.lights ?? []);
  const planned = new Set(EffArray.map((entry: ShadowPassEntry) => entry.shadowMap)(entries));
  const extra = EffArray.filter<DirectionalShadowCasterHandle>(
    (caster) => !caster.disposed && caster.castShadow && !planned.has(caster.shadowMap),
  )(input.shadowCasters ?? []);
  return {
    entries: [
      ...entries,
      ...EffArray.map((caster: DirectionalShadowCasterHandle) =>
        planCaster(planner, caster, NEG_ONE),
      )(extra),
    ],
    lightNodes,
  };
};
