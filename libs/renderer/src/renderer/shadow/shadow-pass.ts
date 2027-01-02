import { FLIPPED } from "@effect-three/numbers";
import { syncShadowMap, tslShadow } from "@effect-three/shading/lights";
import { Array as EffArray, Function as EffFunction, Option } from "effect";

import type { TslHookInput } from "#/renderer/contract.ts";
import type { RendererRuntimeState } from "#/renderer/frame-state/index.ts";
import { isDirectLightKind, shouldRunShadowPass } from "#/renderer/frame-state/index.ts";
import { normalizeCameraInput } from "#/renderer/scene-input/index.ts";
import type { CasterRule, SceneRenderInput } from "#/renderer/scene-input/index.ts";
import type {
  CameraState,
  DirectionalShadowCasterHandle,
  LightDescriptor,
  LightInput,
  Mat4,
  RenderTargetHandle,
} from "#/types.ts";

import { shadowBlurPasses } from "./shadow-blur.ts";
import type { ShadowBlurPass } from "./shadow-blur.ts";
import {
  fromLightMatrix,
  layerMaskFor,
  normalizeLightInput,
  pointShadowCameras,
  shadowCameraOf,
  shadowProjectionOf,
  toShadowMatrix,
} from "./shadow-camera.ts";
import type { CustomLightNodeEntry } from "./shadow-light-hooks.ts";

type CubeLayout = Parameters<typeof pointShadowCameras>[1];

type ShadowMap = DirectionalShadowCasterHandle["shadowMap"];

/** @hime5 effect-three.renderer.shadow-pass.entry */
export interface ShadowPassEntry {
  readonly viewProjection: Mat4;
  readonly shadowCamera: CameraState;
  readonly shadowMap: ShadowMap;
  readonly layerMask: number;
  readonly lightSlot: number;
  readonly renderTarget: RenderTargetHandle;
  readonly face: Option.Option<number>;
  readonly casters: CasterRule;
  readonly blurPasses: readonly ShadowBlurPass[];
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
  readonly cubeLayout: CubeLayout;
}

type SharedEntry = Pick<
  ShadowPassEntry,
  "shadowMap" | "layerMask" | "lightSlot" | "renderTarget" | "casters" | "needsRender"
>;

type SlottedMap = Pick<ShadowPassEntry, "shadowMap" | "lightSlot">;

const casterRuleFor = (filter: LightDescriptor["shadow"]["filter"]): CasterRule => {
  if (filter === "vsm") {
    return "casting-or-receiving";
  }
  return "casting";
};

const planSharedEntry = (
  planner: ShadowPlanner,
  light: LightDescriptor,
  { shadowMap, lightSlot }: SlottedMap,
): SharedEntry => {
  const { filter, layer } = light.shadow;
  syncShadowMap(shadowMap, light.shadow);
  const { renderTarget, isFresh } = planner.state.shadowTargets.targetFor(shadowMap);
  return {
    shadowMap,
    layerMask: layerMaskFor(planner.viewMask, layer),
    lightSlot,
    renderTarget,
    casters: casterRuleFor(filter),
    needsRender: isFresh,
  };
};

const planEntry = (
  planner: ShadowPlanner,
  light: LightDescriptor,
  slotted: SlottedMap,
): Omit<ShadowPassEntry, "markRendered"> => {
  const { shadowMap } = slotted;
  const shadowCamera = shadowCameraOf(light);
  shadowMap.matrix.value = toShadowMatrix(shadowCamera);
  return {
    ...planSharedEntry(planner, light, slotted),
    viewProjection: shadowProjectionOf(shadowCamera),
    shadowCamera,
    face: Option.none(),
    blurPasses: shadowBlurPasses(shadowMap, light.shadow.filter),
  };
};

const planCubeEntries = (
  planner: ShadowPlanner,
  light: LightDescriptor,
  slotted: SlottedMap,
): readonly ShadowPassEntry[] => {
  const { shadowMap } = slotted;
  const shared = planSharedEntry(planner, light, slotted);
  shadowMap.matrix.value = fromLightMatrix(light);
  return EffArray.map((shadowCamera: CameraState, face: number) => {
    shadowMap.near.value = shadowCamera.near;
    shadowMap.far.value = shadowCamera.far;
    return {
      ...shared,
      viewProjection: shadowProjectionOf(shadowCamera),
      shadowCamera,
      face: Option.some(face),
      blurPasses: [],
      needsRender: true,
      markRendered: EffFunction.constVoid,
    };
  })(pointShadowCameras(light, planner.cubeLayout));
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
  readonly entries: readonly ShadowPassEntry[];
}

const planDescriptor = (
  planner: ShadowPlanner,
  light: LightDescriptor,
  slot: number,
): PlannedLight => {
  const { shadow } = light;
  if (Option.isSome(shadow.shadowNode)) {
    return { node: shadow.shadowNode.value, entries: [] };
  }
  const shadowMap = planner.state.shadowTargets.mapForSlot(slot, light);
  const slotted = { shadowMap, lightSlot: slot };
  const node = tslShadow({ shadowMap, filter: shadow.filter });
  if (shadowMap.shape === "cube") {
    return { node, entries: planCubeEntries(planner, light, slotted) };
  }
  const entry = planEntry(planner, light, slotted);
  return { node, entries: [{ ...entry, needsRender: true, markRendered: EffFunction.constVoid }] };
};

const planLight = (
  planner: ShadowPlanner,
  light: LightInput,
  slot: number,
): Option.Option<PlannedLight> => {
  const descriptor = normalizeLightInput(light);
  if (!descriptor.shadow.enabled) {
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
    entries: [planCaster(planner, light, slot)],
  });
};

const planLights = (
  planner: ShadowPlanner,
  lights: readonly LightInput[],
): Readonly<{ entries: readonly ShadowPassEntry[]; lightNodes: ShadowPlan["lightNodes"] }> => {
  const entries: ShadowPassEntry[] = [];
  const lightNodes: CustomLightNodeEntry[] = [];
  const direct = EffArray.filter<LightInput>((light) => isDirectLightKind(light.kind))(lights);
  for (const [slot, light] of direct.entries()) {
    const planned = planLight(planner, light, slot);
    if (Option.isSome(planned)) {
      lightNodes.push({ slot, node: planned.value.node });
      entries.push(...planned.value.entries);
    }
  }
  return { entries, lightNodes };
};

export const planShadows = (
  state: RendererRuntimeState,
  input: SceneRenderInput,
  cubeLayout: CubeLayout,
): ShadowPlan => {
  if (!shouldRunShadowPass(state, input)) {
    return { entries: [], lightNodes: [] };
  }
  state.shadowTargets.releaseDisposed();
  const viewMask = normalizeCameraInput(input.camera, input.cameraLayers).layersMask;
  const planner = { state, viewMask, cubeLayout };
  const { entries, lightNodes } = planLights(planner, input.lights ?? []);
  const planned = new Set(EffArray.map((entry: ShadowPassEntry) => entry.shadowMap)(entries));
  const extra = EffArray.filter<DirectionalShadowCasterHandle>(
    (caster) => !caster.disposed && caster.castShadow && !planned.has(caster.shadowMap),
  )(input.shadowCasters ?? []);
  return {
    entries: [
      ...entries,
      ...EffArray.map((caster: DirectionalShadowCasterHandle) =>
        planCaster(planner, caster, FLIPPED),
      )(extra),
    ],
    lightNodes,
  };
};
