import { ONE, ZERO } from "@effect-three/core/numbers";
import {
  mat4Identity,
  mat4MakeRotationFromQuat,
  mat4Transpose,
  quatFromEuler,
} from "@effect-three/math/math";
import { Option, Predicate } from "effect";

import type { CubeRenderTargetHandle, Mat4 } from "#/types.ts";

import type { SceneEnvironment, SceneRenderInput } from "./scene-types.ts";

/** @hime5 effect-three.renderer.environment.uniforms */
export interface EnvironmentUniforms {
  readonly texture: Option.Option<CubeRenderTargetHandle>;
  readonly params: readonly [number, number, number, number];
  readonly rotation: Mat4;
}

/** @hime5 effect-three.renderer.environment.none */
export const NO_ENVIRONMENT: EnvironmentUniforms = {
  texture: Option.none(),
  params: [ZERO, ZERO, ZERO, ZERO],
  rotation: mat4Identity(),
};

const isCubeTarget = (value: unknown): value is CubeRenderTargetHandle =>
  Predicate.isObject(value) && "isCube" in value && "texture" in value;

const sceneEnvironment = ({
  environment,
  scene,
}: SceneRenderInput): Option.Option<SceneEnvironment> => {
  if (Predicate.isNotUndefined(environment)) {
    return Option.some(environment);
  }
  if (!("environment" in scene)) {
    return Option.none();
  }
  return scene.environment.pipe(
    Option.filter(isCubeTarget),
    Option.map((map) => ({ map, intensity: scene.environmentIntensity })),
  );
};

const environmentUniforms = (environment: SceneEnvironment): EnvironmentUniforms => {
  const { map, intensity = ONE, rotation } = environment;
  let matrix = mat4Identity();
  if (Predicate.isNotUndefined(rotation)) {
    matrix = mat4Transpose(mat4MakeRotationFromQuat(quatFromEuler(rotation)));
  }
  return {
    texture: Option.some(map),
    params: [intensity, map.texture.mipLevelCount - ONE, ZERO, ZERO],
    rotation: matrix,
  };
};

export const resolveEnvironment = (input: SceneRenderInput): EnvironmentUniforms =>
  sceneEnvironment(input).pipe(
    Option.map(environmentUniforms),
    Option.getOrElse(() => NO_ENVIRONMENT),
  );
