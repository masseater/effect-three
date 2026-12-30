import { FIVE, HALF, ONE, ZERO } from "@effect-three/core/numbers";
import { Predicate } from "effect";

import type {
  DepthCompareMode,
  LightDescriptor,
  MaterialSetupContext,
  MutableRgbColor,
  MutableVec3,
  RgbColor,
  ShadowFilterKind,
  TextureFormat,
  TslHookInput,
  Vec3,
} from "#/types.ts";

import { directionalLight, shadowConfig } from "./descriptors.ts";

/** @hime5 effect-three.lights.handles.default-map-size */
const DEFAULT_MAP_SIZE = 512;

/** @hime5 effect-three.lights.handles.default-shadow-far */
const DEFAULT_SHADOW_FAR = 500;

/** @hime5 effect-three.lights.handles.shadow-frustum-bounds */
export interface ShadowFrustumBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  nearPlane: number;
  farPlane: number;
}

export type ReadonlyShadowFrustumBounds = Readonly<ShadowFrustumBounds>;

/** @hime5 effect-three.lights.handles.shadow-map-size */
export interface ShadowMapSize {
  width: number;
  height: number;
}

export type ReadonlyShadowMapSize = Readonly<ShadowMapSize>;

/** @hime5 effect-three.lights.handles.shadow-filter-context */
export interface ShadowFilterContext {
  readonly shadowCoord: TslHookInput;
  readonly depthTexture?: unknown;
  readonly setupContext?: MaterialSetupContext;
}

/** @hime5 effect-three.lights.handles.shadow-coord-hook */
export type ShadowCoordHook = (context?: MaterialSetupContext) => TslHookInput;

/** @hime5 effect-three.lights.handles.shadow-filter-hook */
export type ShadowFilterHook = (context: ShadowFilterContext) => TslHookInput;

/** @hime5 effect-three.lights.handles.caster-options */
export interface DirectionalShadowCasterOptions {
  readonly id?: string;
  readonly castShadow?: boolean;
  readonly color?: RgbColor;
  readonly intensity?: number;
  readonly position?: Vec3;
  readonly target?: Vec3;
  readonly layer?: number;
  readonly frustum?: Readonly<Partial<ReadonlyShadowFrustumBounds>>;
  readonly mapSize?: number | Readonly<Partial<ReadonlyShadowMapSize>>;
  readonly filter?: ShadowFilterKind;
  readonly bias?: number;
  readonly normalBias?: number;
  readonly radius?: number;
  readonly depthBiasLift?: number;
  readonly normalOffsetSwell?: number;
  readonly softness?: number;
  readonly depthFormat?: TextureFormat;
  readonly compareFunction?: DepthCompareMode;
  readonly shadowNode?: TslHookInput | undefined;
  readonly setupShadowCoord?: ShadowCoordHook | undefined;
  readonly setupShadowFilter?: ShadowFilterHook | undefined;
  readonly autoUpdate?: boolean;
  readonly needsUpdate?: boolean;
}

/** @hime5 effect-three.lights.handles.caster-handle */
export interface DirectionalShadowCasterHandle {
  id: string;
  readonly kind: "directional";
  castShadow: boolean;
  color: MutableRgbColor;
  intensity: number;
  position: MutableVec3;
  target: MutableVec3;
  layer: number;
  readonly frustum: ShadowFrustumBounds;
  readonly mapSize: ShadowMapSize;
  filter: ShadowFilterKind;
  bias: number;
  normalBias: number;
  radius: number;
  depthBiasLift: number;
  normalOffsetSwell: number;
  softness: number;
  depthFormat: TextureFormat;
  compareFunction: DepthCompareMode;
  shadowNode: TslHookInput | undefined;
  setupShadowCoord: ShadowCoordHook | undefined;
  setupShadowFilter: ShadowFilterHook | undefined;
  autoUpdate: boolean;
  needsUpdate: boolean;
  readonly version: number;
  readonly disposed: boolean;
  setSpan: (halfExtent: number) => void;
  setFrustum: (bounds: Readonly<Partial<ReadonlyShadowFrustumBounds>>) => void;
  setMapSize: (width: number, height?: number) => void;
  consumeUpdate: () => void;
  clone: () => DirectionalShadowCasterHandle;
  dispose: () => void;
  toDescriptor: () => LightDescriptor;
}

export const cloneVec3 = (source: Vec3): MutableVec3 => ({
  x: source.x,
  y: source.y,
  zz: source.zz,
});

export const cloneColor = (source: RgbColor): MutableRgbColor => ({
  red: source.red,
  green: source.green,
  blue: source.blue,
});

const clampSize = (val: number): number => Math.max(ONE, Math.trunc(val));

const clampLayer = (val: number): number => Math.max(ZERO, Math.trunc(val));

const resolveMapSize = (
  input: number | Readonly<Partial<ReadonlyShadowMapSize>> | undefined,
): ShadowMapSize => {
  if (Predicate.isNumber(input)) {
    const dim = clampSize(input);
    return { width: dim, height: dim };
  }
  const spec = input ?? {};
  return {
    width: clampSize(spec.width ?? DEFAULT_MAP_SIZE),
    height: clampSize(spec.height ?? spec.width ?? DEFAULT_MAP_SIZE),
  };
};

const resolveFrustum = (
  input: Readonly<Partial<ReadonlyShadowFrustumBounds>> | undefined,
): ShadowFrustumBounds => {
  const spec = input ?? {};
  return {
    minX: spec.minX ?? -FIVE,
    maxX: spec.maxX ?? FIVE,
    minY: spec.minY ?? -FIVE,
    maxY: spec.maxY ?? FIVE,
    nearPlane: spec.nearPlane ?? HALF,
    farPlane: spec.farPlane ?? DEFAULT_SHADOW_FAR,
  };
};

const hasCustomShadowHooks = (
  spec: Readonly<{
    shadowNode?: TslHookInput | undefined;
    setupShadowCoord?: ShadowCoordHook | undefined;
    setupShadowFilter?: ShadowFilterHook | undefined;
  }>,
): boolean =>
  Predicate.isNotUndefined(spec.shadowNode) ||
  Predicate.isNotUndefined(spec.setupShadowCoord) ||
  Predicate.isNotUndefined(spec.setupShadowFilter);

const pickNonZero = (primary: number, fallback: number): number => {
  if (primary !== ZERO) {
    return primary;
  }
  return fallback;
};

const pickPositive = (primary: number, fallback: number): number => {
  if (primary > ZERO) {
    return primary;
  }
  return fallback;
};

const resolveDefaultFilter = (options: DirectionalShadowCasterOptions): ShadowFilterKind => {
  if (Predicate.isNotUndefined(options.filter)) {
    return options.filter;
  }
  if (hasCustomShadowHooks(options)) {
    return "custom";
  }
  return "pcf-soft";
};

class DirectionalShadowCasterCore implements DirectionalShadowCasterHandle {
  public id: string;
  public readonly kind = "directional" as const;
  public castShadow: boolean;
  public color: MutableRgbColor;
  public intensity: number;
  public position: MutableVec3;
  public target: MutableVec3;
  public readonly frustum: ShadowFrustumBounds;
  public readonly mapSize: ShadowMapSize;
  public filter: ShadowFilterKind = "pcf-soft";
  public bias = ZERO;
  public normalBias = ZERO;
  public radius = ONE;
  public depthBiasLift = ZERO;
  public normalOffsetSwell = ZERO;
  public softness = ZERO;
  public depthFormat: TextureFormat = "depth16unorm";
  public compareFunction: DepthCompareMode = "less-equal";
  public shadowNode: TslHookInput | undefined;
  public setupShadowCoord: ShadowCoordHook | undefined;
  public setupShadowFilter: ShadowFilterHook | undefined;
  public autoUpdate = true;

  #layer: number;
  #needsUpdate = true;
  #version = ZERO;
  #disposed = false;

  public constructor(options: DirectionalShadowCasterOptions) {
    this.id = options.id ?? "directional-shadow-caster";
    this.castShadow = options.castShadow ?? true;
    this.color = cloneColor(options.color ?? { red: ONE, green: ONE, blue: ONE });
    this.intensity = options.intensity ?? ONE;
    this.position = cloneVec3(options.position ?? { x: ZERO, y: ONE, zz: ZERO });
    this.target = cloneVec3(options.target ?? { x: ZERO, y: ZERO, zz: ZERO });
    this.frustum = resolveFrustum(options.frustum);
    this.mapSize = resolveMapSize(options.mapSize);
    this.#layer = clampLayer(options.layer ?? ZERO);
    this.#applyShadowTuning(options);
  }

  #applyShadowTuning(options: DirectionalShadowCasterOptions): void {
    this.filter = resolveDefaultFilter(options);
    this.bias = options.bias ?? ZERO;
    this.normalBias = options.normalBias ?? ZERO;
    this.radius = options.radius ?? ONE;
    this.depthBiasLift = options.depthBiasLift ?? ZERO;
    this.normalOffsetSwell = options.normalOffsetSwell ?? ZERO;
    this.softness = options.softness ?? ZERO;
    this.#applyShadowHooks(options);
  }

  #applyShadowHooks(options: DirectionalShadowCasterOptions): void {
    this.#needsUpdate = options.needsUpdate ?? true;
    this.depthFormat = options.depthFormat ?? "depth16unorm";
    this.compareFunction = options.compareFunction ?? "less-equal";
    this.autoUpdate = options.autoUpdate ?? true;
    this.shadowNode = options.shadowNode;
    this.setupShadowCoord = options.setupShadowCoord;
    this.setupShadowFilter = options.setupShadowFilter;
  }

  #effectiveFilter(): ShadowFilterKind {
    if (hasCustomShadowHooks(this)) {
      return "custom";
    }
    return this.filter;
  }

  public get layer(): number {
    return this.#layer;
  }

  public set layer(val: number) {
    this.#layer = clampLayer(val);
  }

  public get needsUpdate(): boolean {
    return this.#needsUpdate;
  }

  public set needsUpdate(flag: boolean) {
    this.#needsUpdate = flag;
    if (flag) {
      this.#version += ONE;
    }
  }

  public get version(): number {
    return this.#version;
  }

  public get disposed(): boolean {
    return this.#disposed;
  }

  public setSpan(halfExtent: number): void {
    const span = Math.abs(halfExtent);
    this.frustum.minX = -span;
    this.frustum.minY = -span;
    this.frustum.maxX = span;
    this.frustum.maxY = span;
    this.needsUpdate = true;
  }

  public setFrustum(bounds: Readonly<Partial<ReadonlyShadowFrustumBounds>>): void {
    this.frustum.minX = bounds.minX ?? this.frustum.minX;
    this.frustum.maxX = bounds.maxX ?? this.frustum.maxX;
    this.frustum.minY = bounds.minY ?? this.frustum.minY;
    this.frustum.maxY = bounds.maxY ?? this.frustum.maxY;
    this.frustum.nearPlane = bounds.nearPlane ?? this.frustum.nearPlane;
    this.frustum.farPlane = bounds.farPlane ?? this.frustum.farPlane;
    this.needsUpdate = true;
  }

  public setMapSize(width: number, height?: number): void {
    this.mapSize.width = clampSize(width);
    this.mapSize.height = clampSize(height ?? width);
    this.needsUpdate = true;
  }

  public consumeUpdate(): void {
    this.#needsUpdate = false;
  }

  public clone(): DirectionalShadowCasterHandle {
    const copyOptions: DirectionalShadowCasterOptions = {
      id: this.id,
      castShadow: this.castShadow,
      color: cloneColor(this.color),
      intensity: this.intensity,
      position: cloneVec3(this.position),
      target: cloneVec3(this.target),
      layer: this.#layer,
      frustum: { ...this.frustum },
      mapSize: { ...this.mapSize },
      filter: this.filter,
      bias: this.bias,
      normalBias: this.normalBias,
      radius: this.radius,
      depthBiasLift: this.depthBiasLift,
      normalOffsetSwell: this.normalOffsetSwell,
      softness: this.softness,
      depthFormat: this.depthFormat,
      compareFunction: this.compareFunction,
      shadowNode: this.shadowNode,
      setupShadowCoord: this.setupShadowCoord,
      setupShadowFilter: this.setupShadowFilter,
      autoUpdate: this.autoUpdate,
      needsUpdate: this.#needsUpdate,
    };
    return new DirectionalShadowCasterCore(copyOptions);
  }

  public dispose(): void {
    this.#disposed = true;
  }

  public toDescriptor(): LightDescriptor {
    return directionalLight({
      id: this.id,
      color: cloneColor(this.color),
      intensity: this.intensity,
      position: cloneVec3(this.position),
      target: cloneVec3(this.target),
      shadow: shadowConfig({
        enabled: this.castShadow,
        filter: this.#effectiveFilter(),
        mapSize: this.mapSize.width,
        bias: pickNonZero(this.bias, this.depthBiasLift),
        normalBias: pickNonZero(this.normalBias, this.normalOffsetSwell),
        radius: pickPositive(this.softness, this.radius),
        near: this.frustum.nearPlane,
        far: this.frustum.farPlane,
        shadowNode: this.shadowNode,
      }),
    });
  }
}

export const createDirectionalShadowCaster = (
  options: DirectionalShadowCasterOptions = {},
): DirectionalShadowCasterHandle => new DirectionalShadowCasterCore(options);
