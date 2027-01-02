import { vec3 } from "@effect-three/math/math";
import {
  MIDPOINT,
  NOTHING,
  PHYSICAL_DECAY,
  STEP,
  TWICE,
  VEC2_SIZE,
  WHOLE,
} from "@effect-three/numbers";
import { tslTexture, tslVec3 } from "@effect-three/tsl/tsl";
import { Option, Predicate } from "effect";

import type {
  FogDescriptor,
  LightDescriptor,
  LightKind,
  ReadonlyShadowFrustumBounds,
  RgbColor,
  ShadowConfig,
  ShadowFrustumBounds,
  ShadowMapSize,
  SpotProjection,
  TslHookInput,
} from "#/types.ts";

import { areaLightTable } from "./area-table.ts";

/** @hime5 effect-three.lights.descriptors.shadow-reach */
const SHADOW_REACH = 5;

/** @hime5 effect-three.lights.descriptors.default-map-size */
const DEFAULT_SHADOW_MAP_SIZE = 512;

/** @hime5 effect-three.lights.descriptors.default-shadow-far */
const DEFAULT_SHADOW_FAR = 500;

/** @hime5 effect-three.lights.descriptors.default-fog-far */
const DEFAULT_FOG_FAR = 1000;

/** @hime5 effect-three.lights.descriptors.default-fog-density */
const DEFAULT_FOG_DENSITY = 0.00025;

/** @hime5 effect-three.lights.descriptors.default-rect-size */
const DEFAULT_RECT_SIZE = 10;

/** @hime5 effect-three.lights.descriptors.default-cascades */
const DEFAULT_CASCADES = 4;

/** @hime5 effect-three.lights.descriptors.default-sh-count */
const SH_COEFF_COUNT = 27;

/** @hime5 effect-three.lights.descriptors.pmrem-config */
export interface PmremConfig {
  readonly cubeSize: number;
  readonly sigmaRadians: number;
  readonly maxMipLevels: number;
}

/** @hime5 effect-three.lights.descriptors.white */
const WHITE: RgbColor = { red: 1, green: 1, blue: 1 };

const makeZeroSh = (): readonly number[] => {
  const coeffs: number[] = [];
  for (let idx = 0; idx < SH_COEFF_COUNT; idx += STEP) {
    coeffs.push(NOTHING);
  }
  return coeffs;
};

/** @hime5 effect-three.lights.descriptors.zero-sh */
const ZERO_SH: readonly number[] = makeZeroSh();

export const resolveShadowMapSize = (
  input: number | Partial<ShadowMapSize> = {},
): ShadowMapSize => {
  if (Predicate.isNumber(input)) {
    return resolveShadowMapSize({ width: input });
  }
  const width = input.width ?? DEFAULT_SHADOW_MAP_SIZE;
  return {
    width: Math.max(WHOLE, Math.trunc(width)),
    height: Math.max(WHOLE, Math.trunc(input.height ?? width)),
  };
};

export const resolveShadowFrustum = (
  bounds: Partial<ReadonlyShadowFrustumBounds> = {},
): ShadowFrustumBounds => ({
  minX: bounds.minX ?? -SHADOW_REACH,
  maxX: bounds.maxX ?? SHADOW_REACH,
  minY: bounds.minY ?? -SHADOW_REACH,
  maxY: bounds.maxY ?? SHADOW_REACH,
  nearPlane: bounds.nearPlane ?? MIDPOINT,
  farPlane: bounds.farPlane ?? DEFAULT_SHADOW_FAR,
});

/** @hime5 effect-three.lights.descriptors.shadow-options */
export interface ShadowConfigOptions extends Partial<
  Omit<ShadowConfig, "mapSize" | "frustum" | "shadowNode">
> {
  readonly mapSize?: number | Partial<ShadowMapSize>;
  readonly frustum?: Partial<ReadonlyShadowFrustumBounds>;
  readonly shadowNode?: TslHookInput | undefined;
}

/** @hime5 effect-three.lights.descriptors.shadow-defaults */
const SHADOW_DEFAULTS = {
  enabled: false,
  filter: "pcf",
  depthFormat: "depth24plus",
  bias: 0,
  normalBias: 0,
  radius: 1,
  intensity: 1,
  blurSamples: 8,
  focus: 1,
  aspect: 1,
  layer: 0,
} as const;

export const shadowConfig = (options: ShadowConfigOptions = {}): ShadowConfig => ({
  ...SHADOW_DEFAULTS,
  ...options,
  mapSize: resolveShadowMapSize(options.mapSize),
  frustum: resolveShadowFrustum(options.frustum),
  shadowNode: Option.fromUndefinedOr(options.shadowNode),
});

const lightCoreDefaults = (
  kind: LightKind,
  options: Partial<LightDescriptor>,
): Pick<
  LightDescriptor,
  "id" | "kind" | "color" | "groundColor" | "intensity" | "position" | "target"
> => ({
  id: options.id ?? `${kind}-light`,
  kind,
  color: options.color ?? WHITE,
  groundColor: options.groundColor ?? WHITE,
  intensity: options.intensity ?? WHOLE,
  position: options.position ?? vec3(NOTHING, WHOLE, NOTHING),
  target: options.target ?? vec3(NOTHING, NOTHING, NOTHING),
});

const lightFalloffDefaults = (
  options: Partial<LightDescriptor>,
): Pick<
  LightDescriptor,
  "distance" | "decay" | "angle" | "penumbra" | "projection" | "shCoefficients" | "shadow"
> => ({
  distance: options.distance ?? NOTHING,
  decay: options.decay ?? PHYSICAL_DECAY,
  angle: options.angle ?? Math.PI / (VEC2_SIZE + WHOLE),
  penumbra: options.penumbra ?? NOTHING,
  projection: options.projection ?? Option.none(),
  shCoefficients: options.shCoefficients ?? ZERO_SH,
  shadow: options.shadow ?? shadowConfig(),
});

const panelDefaults = (
  options: Partial<LightDescriptor>,
): Pick<LightDescriptor, "width" | "height" | "up" | "areaTable"> => ({
  width: options.width ?? DEFAULT_RECT_SIZE,
  height: options.height ?? DEFAULT_RECT_SIZE,
  up: options.up ?? vec3(NOTHING, WHOLE, NOTHING),
  areaTable: options.areaTable ?? Option.none(),
});

const makeLight = (kind: LightKind, options: Partial<LightDescriptor> = {}): LightDescriptor => ({
  ...lightCoreDefaults(kind, options),
  ...lightFalloffDefaults(options),
  ...panelDefaults(options),
});

/** @hime5 effect-three.lights.descriptors.light-texture */
type LightTexture = Readonly<{ width: number; height: number }>;

/** @hime5 effect-three.lights.descriptors.spot-options */
export interface SpotLightOptions extends Partial<Omit<LightDescriptor, "kind" | "projection">> {
  readonly map?: LightTexture;
  readonly colorNode?: Option.Option.Value<SpotProjection["tint"]>;
}

const spotTint = ({ map, colorNode }: SpotLightOptions): SpotProjection["tint"] =>
  Option.fromUndefinedOr(colorNode).pipe(
    Option.orElse(() =>
      Option.fromUndefinedOr(map).pipe(
        Option.map(
          (texture) => (coord: ReturnType<typeof tslVec3>) =>
            tslVec3(tslTexture(texture, coord.xy).xyz),
        ),
      ),
    ),
  );

const spotWith = (
  options: SpotLightOptions,
  cone: Pick<SpotProjection, "shape" | "profile">,
): LightDescriptor => {
  const { map: _map, colorNode: _colorNode, ...rest } = options;
  const tint = spotTint(options);
  let projection: Option.Option<SpotProjection> = Option.none();
  if (Option.isSome(tint) || cone.shape !== "cone") {
    projection = Option.some({ ...cone, tint });
  }
  return makeLight("spot", { ...rest, projection });
};

export const ambientLight = (options: Partial<LightDescriptor> = {}): LightDescriptor =>
  makeLight("ambient", options);

export const hemisphereLight = (options: Partial<LightDescriptor> = {}): LightDescriptor =>
  makeLight("hemisphere", options);

export const directionalLight = (options: Partial<LightDescriptor> = {}): LightDescriptor =>
  makeLight("directional", options);

export const pointLight = (options: Partial<LightDescriptor> = {}): LightDescriptor =>
  makeLight("point", options);

export const spotLight = (options: SpotLightOptions = {}): LightDescriptor =>
  spotWith(options, { shape: "cone", profile: Option.none() });

/** @hime5 effect-three.lights.descriptors.ies-spot-options */
export interface IesSpotLightOptions extends SpotLightOptions {
  readonly iesMap?: LightTexture;
}

export const iesSpotLight = (options: IesSpotLightOptions = {}): LightDescriptor => {
  const { iesMap, ...rest } = options;
  if (Predicate.isUndefined(iesMap)) {
    return spotLight(rest);
  }
  return spotWith(rest, { shape: "profile", profile: Option.some(iesMap) });
};

/** @hime5 effect-three.lights.descriptors.projector-options */
export interface ProjectorLightOptions extends SpotLightOptions {
  readonly aspect?: number;
}

const projectorAspect = ({ aspect, map }: ProjectorLightOptions): number => {
  if (Predicate.isNotUndefined(aspect)) {
    return aspect;
  }
  if (Predicate.isNotUndefined(map)) {
    return map.width / map.height;
  }
  return WHOLE;
};

export const projectorLight = (options: ProjectorLightOptions = {}): LightDescriptor => {
  const { aspect: _aspect, ...rest } = options;
  const shadow = { ...(options.shadow ?? shadowConfig()), aspect: projectorAspect(options) };
  return spotWith({ ...rest, shadow }, { shape: "frame", profile: Option.none() });
};

export const rectAreaLight = (options: Partial<LightDescriptor> = {}): LightDescriptor =>
  makeLight("rect-area", { areaTable: Option.some(areaLightTable), ...options });

export const lightProbe = (options: Partial<LightDescriptor> = {}): LightDescriptor =>
  makeLight("probe", options);

export const fog = (
  options: Readonly<Partial<{ color: RgbColor; near: number; far: number }>> = {},
): FogDescriptor => ({
  kind: "linear",
  color: options.color ?? WHITE,
  near: options.near ?? WHOLE,
  far: options.far ?? DEFAULT_FOG_FAR,
  density: 0,
});

export const fogExp2 = (
  options: Readonly<Partial<{ color: RgbColor; density: number }>> = {},
): FogDescriptor => ({
  kind: "exp2",
  color: options.color ?? WHITE,
  near: 0,
  far: 0,
  density: options.density ?? DEFAULT_FOG_DENSITY,
});

export const pmremConfig = (options: Partial<PmremConfig> = {}): PmremConfig => ({
  cubeSize: Math.max(VEC2_SIZE, Math.trunc(options.cubeSize ?? DEFAULT_SHADOW_MAP_SIZE / TWICE)),
  sigmaRadians: options.sigmaRadians ?? NOTHING,
  maxMipLevels: Math.max(WHOLE, Math.trunc(options.maxMipLevels ?? DEFAULT_CASCADES + VEC2_SIZE)),
});
