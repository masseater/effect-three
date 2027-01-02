import { BOX_CORNERS, NOTHING, STEP, WHOLE } from "@effect-three/numbers";
import { freshName } from "@effect-three/tsl/tsl";

import type {
  LightDescriptor,
  MutableRgbColor,
  ReadonlyShadowFrustumBounds,
  RgbColor,
  ShadowFilterKind,
  ShadowFrustumBounds,
  ShadowMapSize,
  TextureFormat,
  TslHookInput,
  Vec3,
} from "#/types.ts";

import type { MutableVec3 } from "./contract.ts";
import {
  directionalLight,
  resolveShadowFrustum,
  resolveShadowMapSize,
  shadowConfig,
} from "./descriptors.ts";
import { createShadowMap } from "./shadow-map.ts";
import type { ShadowMap } from "./shadow-map.ts";
import type { ShadowCoordHook, ShadowFilterHook } from "./shadow-node.ts";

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
  readonly mapSize?: number | Partial<ShadowMapSize>;
  readonly filter?: ShadowFilterKind;
  readonly bias?: number;
  readonly normalBias?: number;
  readonly radius?: number;
  readonly shadowIntensity?: number;
  readonly blurSamples?: number;
  readonly depthFormat?: TextureFormat;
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
  readonly shadowMap: ShadowMap;
  filter: ShadowFilterKind;
  bias: number;
  normalBias: number;
  radius: number;
  shadowIntensity: number;
  blurSamples: number;
  depthFormat: TextureFormat;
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

const clampLayer = (val: number): number => Math.max(NOTHING, Math.trunc(val));

class DirectionalShadowCasterCore implements DirectionalShadowCasterHandle {
  public id: string;
  public readonly kind = "directional" as const;
  public castShadow: boolean;
  public color: MutableRgbColor;
  public intensity: number;
  public position: MutableVec3;
  public target: MutableVec3;
  public readonly frustum: ShadowFrustumBounds;
  public readonly shadowMap: ShadowMap;
  public filter: ShadowFilterKind = "pcf";
  public bias = NOTHING;
  public normalBias = NOTHING;
  public radius = WHOLE;
  public shadowIntensity = WHOLE;
  public blurSamples = BOX_CORNERS;
  public depthFormat: TextureFormat = "depth24plus";
  public shadowNode: TslHookInput | undefined;
  public setupShadowCoord: ShadowCoordHook | undefined;
  public setupShadowFilter: ShadowFilterHook | undefined;
  public autoUpdate = true;

  #mapSize: ShadowMapSize;
  #layer: number = NOTHING;
  #needsUpdate = true;
  #version = NOTHING;
  #disposed = false;

  public constructor(options: DirectionalShadowCasterOptions) {
    this.id = options.id ?? freshName("directional-shadow-caster");
    this.castShadow = options.castShadow ?? true;
    this.color = cloneColor(options.color ?? { red: 1, green: 1, blue: 1 });
    this.intensity = options.intensity ?? WHOLE;
    this.position = cloneVec3(options.position ?? { x: 0, y: 1, zz: 0 });
    this.target = cloneVec3(options.target ?? { x: 0, y: 0, zz: 0 });
    this.frustum = resolveShadowFrustum(options.frustum);
    this.#mapSize = resolveShadowMapSize(options.mapSize);
    this.shadowMap = createShadowMap(this.id);
    this.#applyShadowTuning(options);
  }

  #applyShadowTuning(options: DirectionalShadowCasterOptions): void {
    this.#layer = clampLayer(options.layer ?? NOTHING);
    this.filter = options.filter ?? "pcf";
    this.bias = options.bias ?? NOTHING;
    this.normalBias = options.normalBias ?? NOTHING;
    this.radius = options.radius ?? WHOLE;
    this.shadowIntensity = options.shadowIntensity ?? WHOLE;
    this.blurSamples = options.blurSamples ?? BOX_CORNERS;
    this.#applyShadowHooks(options);
  }

  #applyShadowHooks(options: DirectionalShadowCasterOptions): void {
    this.#needsUpdate = options.needsUpdate ?? true;
    this.depthFormat = options.depthFormat ?? "depth24plus";
    this.autoUpdate = options.autoUpdate ?? true;
    this.shadowNode = options.shadowNode;
    this.setupShadowCoord = options.setupShadowCoord;
    this.setupShadowFilter = options.setupShadowFilter;
  }

  public get mapSize(): ShadowMapSize {
    return this.#mapSize;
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
      this.#version += STEP;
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
    this.#mapSize = resolveShadowMapSize({ width, height: height ?? width });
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
      mapSize: this.#mapSize,
      filter: this.filter,
      bias: this.bias,
      normalBias: this.normalBias,
      radius: this.radius,
      shadowIntensity: this.shadowIntensity,
      blurSamples: this.blurSamples,
      depthFormat: this.depthFormat,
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
    this.shadowMap.depthTexture.dispose();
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
        filter: this.filter,
        mapSize: this.#mapSize,
        depthFormat: this.depthFormat,
        bias: this.bias,
        normalBias: this.normalBias,
        radius: this.radius,
        intensity: this.shadowIntensity,
        blurSamples: this.blurSamples,
        frustum: { ...this.frustum },
        layer: this.#layer,
        shadowNode: this.shadowNode,
      }),
    });
  }
}

export const createDirectionalShadowCaster = (
  options: DirectionalShadowCasterOptions = {},
): DirectionalShadowCasterHandle => new DirectionalShadowCasterCore(options);
