import { ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { vec3Normalize, vec3Sub } from "@effect-three/math/math";
import { Number as EffNumber, Predicate } from "effect";

import type { LightDescriptor, LightInput, TextureInput } from "#/types.ts";

import type { RendererRuntimeState } from "./renderer-runtime-state.ts";
import type { SceneDrawItem } from "./scene-collect.ts";
import type { SceneRenderInput } from "./scene-types.ts";
import { normalizeLightInput, normalizeTextureInput } from "./targets.ts";

/** @hime5 effect-three.renderer.scene-lights.max-lights */
export const MAX_SCENE_LIGHTS = 8;

/** @hime5 effect-three.renderer.scene-lights.stride */
const LIGHT_VEC4_STRIDE = 4;

/** @hime5 effect-three.renderer.scene-lights.packed */
export interface PackedLights {
  readonly ambient: readonly [number, number, number];
  readonly hemiSky: readonly [number, number, number];
  readonly hemiGround: readonly [number, number, number];
  readonly hemiDir: readonly [number, number, number];
  readonly hasHemi: number;
  readonly lightCount: number;
  readonly posType: Float32Array;
  readonly colorInt: Float32Array;
  readonly dirDecay: Float32Array;
  readonly spotParams: Float32Array;
}

export const isDirectLightKind = (kind: LightInput["kind"]): boolean =>
  kind === "directional" || kind === "point" || kind === "spot";

const packPointOrSpotLight = (target: PackedLights, light: LightDescriptor, off: number): void => {
  let kindCode = TWO;
  if (light.kind === "spot") {
    kindCode = THREE;
  }
  target.posType.set([light.position.x, light.position.y, light.position.zz, kindCode], off);
  const axis = vec3Normalize(vec3Sub(light.position, light.target));
  target.dirDecay.set([axis.x, axis.y, axis.zz, light.decay], off);
  const pen = EffNumber.clamp(light.penumbra, { minimum: ZERO, maximum: ONE });
  target.spotParams.set(
    [Math.cos(light.angle), Math.cos(light.angle * (ONE - pen)), ZERO, ZERO],
    off,
  );
};

const packDirectLightSlot = (state: PackedLights, light: LightDescriptor): PackedLights => {
  if (state.lightCount >= MAX_SCENE_LIGHTS) {
    return state;
  }
  const off = state.lightCount * LIGHT_VEC4_STRIDE;
  state.colorInt.set(
    [
      light.color.red * light.intensity,
      light.color.green * light.intensity,
      light.color.blue * light.intensity,
      light.distance,
    ],
    off,
  );
  if (light.kind === "directional") {
    const dir = vec3Normalize(vec3Sub(light.position, light.target));
    state.posType.set([dir.x, dir.y, dir.zz, ONE], off);
  } else {
    packPointOrSpotLight(state, light, off);
  }
  return { ...state, lightCount: state.lightCount + ONE };
};

const withHemiLight = (state: PackedLights, light: LightDescriptor): PackedLights => {
  const dir = vec3Normalize(light.position);
  return {
    ...state,
    hemiSky: [
      light.color.red * light.intensity,
      light.color.green * light.intensity,
      light.color.blue * light.intensity,
    ],
    hemiGround: [
      light.groundColor.red * light.intensity,
      light.groundColor.green * light.intensity,
      light.groundColor.blue * light.intensity,
    ],
    hemiDir: [dir.x, dir.y, dir.zz],
    hasHemi: ONE,
  };
};

const accumulateLight = (state: PackedLights, light: LightDescriptor): PackedLights => {
  if (light.kind === "ambient") {
    return {
      ...state,
      ambient: [
        state.ambient[ZERO] + light.color.red * light.intensity,
        state.ambient[ONE] + light.color.green * light.intensity,
        state.ambient[TWO] + light.color.blue * light.intensity,
      ],
    };
  }
  if (light.kind === "hemisphere") {
    return withHemiLight(state, light);
  }
  if (isDirectLightKind(light.kind)) {
    return packDirectLightSlot(state, light);
  }
  return state;
};

export const packSceneLights = (lights: readonly LightInput[] | undefined): PackedLights => {
  const bufSize = MAX_SCENE_LIGHTS * LIGHT_VEC4_STRIDE;
  let state: PackedLights = {
    ambient: [ZERO, ZERO, ZERO],
    hemiSky: [ZERO, ZERO, ZERO],
    hemiGround: [ZERO, ZERO, ZERO],
    hemiDir: [ZERO, ONE, ZERO],
    hasHemi: ZERO,
    lightCount: ZERO,
    posType: new Float32Array(bufSize),
    colorInt: new Float32Array(bufSize),
    dirDecay: new Float32Array(bufSize),
    spotParams: new Float32Array(bufSize),
  };
  for (const light of lights ?? []) {
    state = accumulateLight(state, normalizeLightInput(light));
  }
  return state;
};

export const resolveClearRgbaTuple = (
  state: RendererRuntimeState,
  input: SceneRenderInput,
): readonly [number, number, number, number] => {
  const col = input.clearColor ?? state.getClearColor();
  return [col.red, col.green, col.blue, input.clearAlpha ?? state.getClearAlpha()];
};

export const resolveDrawIndexRangeCount = (item: SceneDrawItem, totalIndices: number): number => {
  if (item.hasExplicitRange) {
    return EffNumber.clamp(totalIndices - item.indexStart, {
      minimum: ZERO,
      maximum: item.indexCount,
    });
  }
  return totalIndices;
};

/** @hime5 effect-three.renderer.scene-lights.primitive-counts */
const PRIMITIVE_COUNTS = {
  "triangle-list": (count) => Math.floor(count / THREE),
  "line-list": (count) => Math.floor(count / TWO),
  "line-strip": (count) => Math.max(ZERO, count - ONE),
  "point-list": (count) => count,
} as const satisfies Record<SceneDrawItem["topology"], (count: number) => number>;

export const countPrimitives = (topology: SceneDrawItem["topology"], count: number): number =>
  PRIMITIVE_COUNTS[topology](count);

export const resolveTextureLabel = (texture: TextureInput): string =>
  normalizeTextureInput(texture).id;

export const shouldRunShadowPass = (
  state: RendererRuntimeState,
  input: SceneRenderInput,
): boolean => state.getShadowMapEnabled() || Predicate.isNotUndefined(input.shadowCasters);

export const clampRangeByteLength = (
  totalBytes: number,
  byteOff: number,
  requestedBytes: number,
): number =>
  EffNumber.clamp(requestedBytes, {
    minimum: ZERO,
    maximum: Math.max(ZERO, totalBytes - byteOff),
  });
