import { NOTHING, PHYSICAL_DECAY, WHOLE } from "@effect-three/numbers";
import { freshName } from "@effect-three/tsl/tsl";
import { Predicate } from "effect";

import type {
  LightDescriptor,
  MaterialSetupContext,
  MutableRgbColor,
  RgbColor,
  TslHookInput,
  Vec3,
} from "#/types.ts";

import type { MutableVec3 } from "./contract.ts";
import { pointLight } from "./descriptors.ts";
import { cloneColor, cloneVec3 } from "./handles.ts";

/** @hime5 effect-three.lights.point-handle.setup-context */
export interface PointLightSetupContext {
  readonly lightVector: TslHookInput;
  readonly setupContext?: MaterialSetupContext;
}

/** @hime5 effect-three.lights.point-handle.setup-hook */
export type PointLightSetupHook = (context: PointLightSetupContext) => TslHookInput | undefined;

/** @hime5 effect-three.lights.point-handle.options */
export interface CustomPointLightOptions {
  readonly id?: string;
  readonly color?: RgbColor;
  readonly intensity?: number;
  readonly position?: Vec3;
  readonly distance?: number;
  readonly decay?: number;
  readonly rangeSquared?: number;
  readonly rangeNode?: TslHookInput | undefined;
  readonly attenuationNode?: TslHookInput | undefined;
  readonly lightNode?: TslHookInput | undefined;
  readonly setupLight?: PointLightSetupHook | undefined;
}

/** @hime5 effect-three.lights.point-handle.handle */
export interface CustomPointLightHandle {
  id: string;
  readonly kind: "point";
  color: MutableRgbColor;
  intensity: number;
  position: MutableVec3;
  distance: number;
  decay: number;
  rangeSquared: number;
  rangeNode: TslHookInput | undefined;
  attenuationNode: TslHookInput | undefined;
  lightNode: TslHookInput | undefined;
  setupLight: PointLightSetupHook | undefined;
  readonly disposed: boolean;
  setColor: (red: number, green: number, blue: number) => void;
  setPosition: (x: number, y: number, zz: number) => void;
  clone: () => CustomPointLightHandle;
  dispose: () => void;
  toDescriptor: () => LightDescriptor;
}

const resolveInitialRangeSquared = (options: CustomPointLightOptions, distance: number): number => {
  if (Predicate.isNotUndefined(options.rangeSquared)) {
    return Math.max(NOTHING, options.rangeSquared);
  }
  const intensity = options.intensity ?? WHOLE;
  if (intensity > NOTHING && distance > NOTHING) {
    return distance * distance;
  }
  return NOTHING;
};

const resolveDescriptorDistance = (distance: number, rangeSquared: number): number => {
  if (distance > NOTHING) {
    return distance;
  }
  if (rangeSquared > NOTHING) {
    return Math.sqrt(rangeSquared);
  }
  return NOTHING;
};

class CustomPointLightCore implements CustomPointLightHandle {
  public id: string;
  public readonly kind = "point" as const;
  public color: MutableRgbColor;
  public intensity: number;
  public position: MutableVec3;
  public distance: number;
  public decay: number;
  public rangeSquared: number;
  public rangeNode: TslHookInput | undefined;
  public attenuationNode: TslHookInput | undefined;
  public lightNode: TslHookInput | undefined;
  public setupLight: PointLightSetupHook | undefined;

  #disposed = false;

  public constructor(options: CustomPointLightOptions) {
    const distance = Math.max(NOTHING, options.distance ?? NOTHING);
    this.id = options.id ?? freshName("custom-point-light");
    this.color = cloneColor(options.color ?? { red: 1, green: 1, blue: 1 });
    this.intensity = options.intensity ?? WHOLE;
    this.position = cloneVec3(options.position ?? { x: 0, y: 0, zz: 0 });
    this.distance = distance;
    this.decay = options.decay ?? PHYSICAL_DECAY;
    this.rangeSquared = resolveInitialRangeSquared(options, distance);
    this.#applyHooks(options);
  }

  #applyHooks(options: CustomPointLightOptions): void {
    this.rangeNode = options.rangeNode;
    this.attenuationNode = options.attenuationNode;
    this.lightNode = options.lightNode;
    this.setupLight = options.setupLight;
  }

  public get disposed(): boolean {
    return this.#disposed;
  }

  public setColor(red: number, green: number, blue: number): void {
    this.color.red = red;
    this.color.green = green;
    this.color.blue = blue;
  }

  public setPosition(x: number, y: number, zz: number): void {
    this.position.x = x;
    this.position.y = y;
    this.position.zz = zz;
  }

  public clone(): CustomPointLightHandle {
    return new CustomPointLightCore({
      id: this.id,
      color: cloneColor(this.color),
      intensity: this.intensity,
      position: cloneVec3(this.position),
      distance: this.distance,
      decay: this.decay,
      rangeSquared: this.rangeSquared,
      rangeNode: this.rangeNode,
      attenuationNode: this.attenuationNode,
      lightNode: this.lightNode,
      setupLight: this.setupLight,
    });
  }

  public dispose(): void {
    this.#disposed = true;
  }

  public toDescriptor(): LightDescriptor {
    return pointLight({
      id: this.id,
      color: cloneColor(this.color),
      intensity: this.intensity,
      position: cloneVec3(this.position),
      distance: resolveDescriptorDistance(this.distance, this.rangeSquared),
      decay: this.decay,
    });
  }
}

export const createCustomPointLight = (
  options: CustomPointLightOptions = {},
): CustomPointLightHandle => new CustomPointLightCore(options);
