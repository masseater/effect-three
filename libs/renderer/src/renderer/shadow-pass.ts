import { ONE, ZERO } from "@effect-three/core/numbers";
import { mat4Multiply } from "@effect-three/math/math";
import { depthTexture } from "@effect-three/shading/textures";
import { cameraLookAt, orthographicCamera } from "@effect-three/spatial/cameras";
import { layerMaskOf } from "@effect-three/spatial/scene";
import { Option, Predicate } from "effect";

import type {
  CameraState,
  DepthCompareMode,
  DirectionalShadowCasterHandle,
  LightInput,
  Mat4,
  RenderTargetHandle,
  TextureFormat,
  TslHookInput,
} from "#/types.ts";

import type { ShadowTargetStore } from "./renderer-runtime-state.ts";
import { createRenderTarget, normalizeLightInput } from "./targets.ts";

/** @hime5 effect-three.renderer.shadow-pass.default-extent */
const DEFAULT_SHADOW_HALF_EXTENT = 10;

/** @hime5 effect-three.renderer.shadow-pass.rt-gen */
const SHADOW_RT_GEN = { next: ZERO };

export type ShadowDepthMode = CameraState["depthMode"];

/** @hime5 effect-three.renderer.shadow-pass.plan-opts */
export type ShadowPlanTargetArg =
  | ShadowTargetStore
  | Readonly<{ store: ShadowTargetStore; depthMode?: ShadowDepthMode }>;

/** @hime5 effect-three.renderer.shadow-pass.plan-entry */
export interface ShadowPassEntry {
  readonly id: string;
  readonly lightShadowMatrix: Mat4;
  readonly shadowCamera: CameraState;
  readonly layerMask: number;
  readonly mapWidth: number;
  readonly mapHeight: number;
  readonly bias: number;
  readonly normalBias: number;
  readonly depthBiasLift: number;
  readonly normalOffsetSwell: number;
  readonly softness: number;
  readonly renderTarget: RenderTargetHandle;
  readonly customShadowNode: Option.Option<TslHookInput>;
  readonly setupShadowCoord?: DirectionalShadowCasterHandle["setupShadowCoord"];
  readonly setupShadowFilter?: DirectionalShadowCasterHandle["setupShadowFilter"];
  readonly caster?: DirectionalShadowCasterHandle;
  readonly needsRender: boolean;
  readonly markRendered: () => void;
}

const isCasterHandle = (light: LightInput): light is DirectionalShadowCasterHandle =>
  "consumeUpdate" in light;

const resolvePlanConfig = (
  arg: ShadowPlanTargetArg,
): Readonly<{ store: ShadowTargetStore; depthMode: ShadowDepthMode }> => {
  if ("store" in arg) {
    return { store: arg.store, depthMode: arg.depthMode ?? "webgpu-zero-to-one" };
  }
  return { store: arg, depthMode: "webgpu-zero-to-one" };
};

export const buildShadowCameraForCaster = (
  caster: DirectionalShadowCasterHandle,
  depthMode: ShadowDepthMode = "webgpu-zero-to-one",
): CameraState => {
  const base = orthographicCamera({
    left: caster.frustum.minX,
    right: caster.frustum.maxX,
    top: caster.frustum.maxY,
    bottom: caster.frustum.minY,
    near: caster.frustum.nearPlane,
    far: caster.frustum.farPlane,
    position: { x: caster.position.x, y: caster.position.y, zz: caster.position.zz },
    depthMode,
  });
  return cameraLookAt(base, { x: caster.target.x, y: caster.target.y, zz: caster.target.zz });
};

export const computeLightShadowMatrix = (
  caster: DirectionalShadowCasterHandle,
  depthMode: ShadowDepthMode = "webgpu-zero-to-one",
): Mat4 => {
  const cam = buildShadowCameraForCaster(caster, depthMode);
  return mat4Multiply(cam.projectionMatrix, cam.viewMatrix);
};

const createShadowDepthTarget = (
  id: string,
  dims: Readonly<{
    width: number;
    height: number;
    format: TextureFormat;
    compare: DepthCompareMode;
  }>,
): RenderTargetHandle => {
  SHADOW_RT_GEN.next += ONE;
  const tag = `${id}-shadow-${String(SHADOW_RT_GEN.next)}`;
  return createRenderTarget({
    id: `${tag}-rt`,
    width: dims.width,
    height: dims.height,
    colorCount: ZERO,
    hasDepth: true,
    depthTexture: depthTexture({
      id: `${tag}-depth`,
      width: dims.width,
      height: dims.height,
      format: dims.format,
      compareFunction: dims.compare,
    }),
  });
};

const ensureCachedShadowRt = (
  store: ShadowTargetStore,
  spec: Readonly<{
    id: string;
    width: number;
    height: number;
    format: TextureFormat;
    compare: DepthCompareMode;
  }>,
): RenderTargetHandle => {
  const existing = store.get(spec.id);
  if (
    Predicate.isNotUndefined(existing) &&
    !existing.disposed &&
    existing.width === spec.width &&
    existing.height === spec.height
  ) {
    return existing;
  }
  if (Predicate.isNotUndefined(existing) && !existing.disposed) {
    existing.dispose();
  }
  const created = createShadowDepthTarget(spec.id, spec);
  store.set(spec.id, created);
  return created;
};

const buildEntryFromCaster = (
  caster: DirectionalShadowCasterHandle,
  cfg: Readonly<{ store: ShadowTargetStore; depthMode: ShadowDepthMode }>,
): ShadowPassEntry => {
  const cam = buildShadowCameraForCaster(caster, cfg.depthMode);
  const rt = ensureCachedShadowRt(cfg.store, {
    id: caster.id,
    width: caster.mapSize.width,
    height: caster.mapSize.height,
    format: caster.depthFormat,
    compare: caster.compareFunction,
  });
  return {
    id: caster.id,
    lightShadowMatrix: mat4Multiply(cam.projectionMatrix, cam.viewMatrix),
    shadowCamera: cam,
    layerMask: layerMaskOf(caster.layer),
    mapWidth: caster.mapSize.width,
    mapHeight: caster.mapSize.height,
    bias: caster.bias,
    normalBias: caster.normalBias,
    depthBiasLift: caster.depthBiasLift,
    normalOffsetSwell: caster.normalOffsetSwell,
    softness: caster.softness,
    renderTarget: rt,
    customShadowNode: Option.fromUndefinedOr(caster.shadowNode),
    setupShadowCoord: caster.setupShadowCoord,
    setupShadowFilter: caster.setupShadowFilter,
    caster,
    needsRender: caster.castShadow && (caster.autoUpdate || caster.needsUpdate),
    markRendered: (): void => {
      caster.consumeUpdate();
    },
  };
};

const buildDescShadowCam = (
  desc: ReturnType<typeof normalizeLightInput>,
  depthMode: ShadowDepthMode,
): CameraState =>
  cameraLookAt(
    orthographicCamera({
      left: -DEFAULT_SHADOW_HALF_EXTENT,
      right: DEFAULT_SHADOW_HALF_EXTENT,
      top: DEFAULT_SHADOW_HALF_EXTENT,
      bottom: -DEFAULT_SHADOW_HALF_EXTENT,
      near: desc.shadow.near,
      far: desc.shadow.far,
      position: desc.position,
      depthMode,
    }),
    desc.target,
  );

const buildEntryFromLightDescriptor = (
  light: LightInput,
  cfg: Readonly<{ store: ShadowTargetStore; depthMode: ShadowDepthMode }>,
): Option.Option<ShadowPassEntry> => {
  const desc = normalizeLightInput(light);
  if (desc.kind !== "directional" || !desc.shadow.enabled) {
    return Option.none();
  }
  const cam = buildDescShadowCam(desc, cfg.depthMode);
  const size = Math.max(ONE, Math.trunc(desc.shadow.mapSize));
  const rt = ensureCachedShadowRt(cfg.store, {
    id: desc.id,
    width: size,
    height: size,
    format: "depth16unorm",
    compare: "less-equal",
  });
  return Option.some({
    id: desc.id,
    lightShadowMatrix: mat4Multiply(cam.projectionMatrix, cam.viewMatrix),
    shadowCamera: cam,
    layerMask: ONE,
    mapWidth: size,
    mapHeight: size,
    bias: desc.shadow.bias,
    normalBias: desc.shadow.normalBias,
    depthBiasLift: ZERO,
    normalOffsetSwell: ZERO,
    softness: ZERO,
    renderTarget: rt,
    customShadowNode: desc.shadow.shadowNode,
    needsRender: true,
    markRendered: (): void => {
      if (size < ZERO) {
        cfg.store.clear();
      }
    },
  });
};

const buildEntryForLight = (
  light: LightInput,
  cfg: Readonly<{ store: ShadowTargetStore; depthMode: ShadowDepthMode }>,
): Option.Option<ShadowPassEntry> => {
  if (isCasterHandle(light)) {
    if (light.disposed) {
      return Option.none();
    }
    return Option.some(buildEntryFromCaster(light, cfg));
  }
  return buildEntryFromLightDescriptor(light, cfg);
};

const gatherShadowCandidates = (
  lights: readonly LightInput[] | undefined,
  explicitCasters: readonly DirectionalShadowCasterHandle[] | undefined,
  cfg: Readonly<{ store: ShadowTargetStore; depthMode: ShadowDepthMode }>,
): readonly ShadowPassEntry[] => {
  const raw: ShadowPassEntry[] = [];
  for (const caster of explicitCasters ?? []) {
    if (!caster.disposed) {
      raw.push(buildEntryFromCaster(caster, cfg));
    }
  }
  for (const light of lights ?? []) {
    const built = buildEntryForLight(light, cfg);
    if (Option.isSome(built)) {
      raw.push(built.value);
    }
  }
  return raw;
};

export const collectShadowPassPlan = (
  lights: readonly LightInput[] | undefined,
  explicitCasters: readonly DirectionalShadowCasterHandle[] | undefined,
  storeOrOpts: ShadowPlanTargetArg,
): readonly ShadowPassEntry[] => {
  const cfg = resolvePlanConfig(storeOrOpts);
  const out: ShadowPassEntry[] = [];
  const seen = new Set<string>();
  for (const entry of gatherShadowCandidates(lights, explicitCasters, cfg)) {
    if (!seen.has(entry.id)) {
      seen.add(entry.id);
      out.push(entry);
    }
  }
  return out;
};
