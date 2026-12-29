import { ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { vec3 } from "@effect-three/math/math";
import { Option } from "effect";

import type {
  FogDescriptor,
  LightDescriptor,
  LightKind,
  RgbColor,
  ShadowConfig,
  ShadowFilterKind,
  TslHookInput,
} from "#/types.ts";

/** @hime5 effect-three.lights.descriptors.default-map-size */
const DEFAULT_SHADOW_MAP_SIZE = 512;

/** @hime5 effect-three.lights.descriptors.default-shadow-near */
const DEFAULT_SHADOW_NEAR = 0.5;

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
const WHITE: RgbColor = { red: ONE, green: ONE, blue: ONE };

const makeZeroSh = (): readonly number[] => {
  const coeffs: number[] = [];
  for (let idx = ZERO; idx < SH_COEFF_COUNT; idx += ONE) {
    coeffs.push(ZERO);
  }
  return coeffs;
};

/** @hime5 effect-three.lights.descriptors.zero-sh */
const ZERO_SH: readonly number[] = makeZeroSh();

export const shadowConfig = (
  options: Readonly<
    Partial<{
      enabled: boolean;
      filter: ShadowFilterKind;
      mapSize: number;
      bias: number;
      normalBias: number;
      radius: number;
      near: number;
      far: number;
      cascadeCount: number;
      customTag: string;
      shadowNode: TslHookInput | undefined;
    }>
  > = {},
): ShadowConfig => ({
  enabled: options.enabled ?? false,
  filter: options.filter ?? "pcf-soft",
  mapSize: Math.max(ONE, Math.trunc(options.mapSize ?? DEFAULT_SHADOW_MAP_SIZE)),
  bias: options.bias ?? ZERO,
  normalBias: options.normalBias ?? ZERO,
  radius: options.radius ?? ONE,
  near: options.near ?? DEFAULT_SHADOW_NEAR,
  far: options.far ?? DEFAULT_SHADOW_FAR,
  cascadeCount: Math.max(ONE, Math.trunc(options.cascadeCount ?? DEFAULT_CASCADES)),
  customTag: Option.fromUndefinedOr(options.customTag),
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
  intensity: options.intensity ?? ONE,
  position: options.position ?? vec3(ZERO, ONE, ZERO),
  target: options.target ?? vec3(ZERO, ZERO, ZERO),
});

const lightFalloffDefaults = (
  options: Partial<LightDescriptor>,
): Pick<
  LightDescriptor,
  "distance" | "decay" | "angle" | "penumbra" | "width" | "height" | "shCoefficients" | "shadow"
> => ({
  distance: options.distance ?? ZERO,
  decay: options.decay ?? TWO,
  angle: options.angle ?? Math.PI / (TWO + ONE),
  penumbra: options.penumbra ?? ZERO,
  width: options.width ?? DEFAULT_RECT_SIZE,
  height: options.height ?? DEFAULT_RECT_SIZE,
  shCoefficients: options.shCoefficients ?? ZERO_SH,
  shadow: options.shadow ?? shadowConfig(),
});

const makeLight = (kind: LightKind, options: Partial<LightDescriptor> = {}): LightDescriptor => ({
  ...lightCoreDefaults(kind, options),
  ...lightFalloffDefaults(options),
});

export const ambientLight = (options: Partial<LightDescriptor> = {}): LightDescriptor =>
  makeLight("ambient", options);

export const hemisphereLight = (options: Partial<LightDescriptor> = {}): LightDescriptor =>
  makeLight("hemisphere", options);

export const directionalLight = (options: Partial<LightDescriptor> = {}): LightDescriptor =>
  makeLight("directional", options);

export const pointLight = (options: Partial<LightDescriptor> = {}): LightDescriptor =>
  makeLight("point", options);

export const spotLight = (options: Partial<LightDescriptor> = {}): LightDescriptor =>
  makeLight("spot", options);

export const rectAreaLight = (options: Partial<LightDescriptor> = {}): LightDescriptor =>
  makeLight("rect-area", options);

export const lightProbe = (options: Partial<LightDescriptor> = {}): LightDescriptor =>
  makeLight("probe", options);

export const fog = (
  options: Readonly<Partial<{ color: RgbColor; near: number; far: number }>> = {},
): FogDescriptor => ({
  kind: "linear",
  color: options.color ?? WHITE,
  near: options.near ?? ONE,
  far: options.far ?? DEFAULT_FOG_FAR,
  density: ZERO,
});

export const fogExp2 = (
  options: Readonly<Partial<{ color: RgbColor; density: number }>> = {},
): FogDescriptor => ({
  kind: "exp2",
  color: options.color ?? WHITE,
  near: ZERO,
  far: ZERO,
  density: options.density ?? DEFAULT_FOG_DENSITY,
});

export const pmremConfig = (options: Partial<PmremConfig> = {}): PmremConfig => ({
  cubeSize: Math.max(TWO, Math.trunc(options.cubeSize ?? DEFAULT_SHADOW_MAP_SIZE / TWO)),
  sigmaRadians: options.sigmaRadians ?? ZERO,
  maxMipLevels: Math.max(ONE, Math.trunc(options.maxMipLevels ?? DEFAULT_CASCADES + TWO)),
});
