import type { tslFloat, tslVec3 } from "@effect-three/tsl/tsl";

import type { LightKind, TslHookInput } from "#/types.ts";

type FloatNode = ReturnType<typeof tslFloat>;

type Vec3Node = ReturnType<typeof tslVec3>;

export type DirectLightKind = Extract<LightKind, "directional" | "point" | "spot">;

/** @hime5 effect-three.materials.lighting-model.direct-input */
export interface LightingDirectInput {
  readonly lightKind: DirectLightKind;
  readonly lightDirection: Vec3Node;
  readonly lightColor: Vec3Node;
  readonly unshadowedLightColor: Vec3Node;
  readonly lightShadow: FloatNode;
}

/** @hime5 effect-three.materials.lighting-model.indirect-input */
export interface LightingIndirectInput {
  readonly irradiance: Vec3Node;
  readonly ambientOcclusion: FloatNode;
}

/** @hime5 effect-three.materials.lighting-model.finish-input */
export interface LightingFinishInput {
  readonly outgoingLight: Vec3Node;
}

/** @hime5 effect-three.materials.lighting-model.reflected */
export interface ReflectedLight {
  readonly diffuse?: TslHookInput;
  readonly specular?: TslHookInput;
}

/** @hime5 effect-three.materials.lighting-model.model */
export interface LightingModel {
  readonly direct: (input: LightingDirectInput) => ReflectedLight;
  readonly indirect: (input: LightingIndirectInput) => ReflectedLight;
  readonly finish: (input: LightingFinishInput) => TslHookInput;
}

const reflectNothing = (): ReflectedLight => ({});

const keepOutgoingLight = (input: LightingFinishInput): TslHookInput => input.outgoingLight;

export const createLightingModel = (stages: Readonly<Partial<LightingModel>>): LightingModel => ({
  direct: reflectNothing,
  indirect: reflectNothing,
  finish: keepOutgoingLight,
  ...stages,
});
