import { NEG_ONE, ONE, ZERO } from "@effect-three/core/numbers";
import {
  mat4Identity,
  mat4MakeRotationFromQuat,
  mat4Transpose,
  quatFromEuler,
} from "@effect-three/math/math";
import { Option, Predicate } from "effect";

import type { CubeTextureHandle, Mat4, MaterialDescriptor } from "#/types.ts";

import type { EnvironmentStore } from "./environment-store.ts";
import {
  environmentSource,
  isEnvironmentLit,
  isEnvironmentMap,
  isMirrorKind,
} from "./material-environment.ts";
import type { EnvironmentMap } from "./material-environment.ts";
import type { SceneEnvironment, SceneRenderInput } from "./scene-types.ts";

/** @hime5 effect-three.renderer.environment.uniforms */
export interface EnvironmentUniforms {
  readonly texture: Option.Option<CubeTextureHandle>;
  readonly params: readonly [number, number, number, number];
  readonly rotation: Mat4;
}

/** @hime5 effect-three.renderer.environment.none */
export const NO_ENVIRONMENT: EnvironmentUniforms = {
  texture: Option.none(),
  params: [ZERO, ZERO, ONE, ONE],
  rotation: mat4Identity(),
};

type Turn = NonNullable<SceneEnvironment["rotation"]>;

export const sceneEnvironment = ({
  environment,
  scene,
}: Pick<SceneRenderInput, "environment" | "scene">): Option.Option<SceneEnvironment> => {
  if (Predicate.isNotUndefined(environment)) {
    return Option.some(environment);
  }
  if (!("environment" in scene)) {
    return Option.none();
  }
  return scene.environment.pipe(
    Option.filter(isEnvironmentMap),
    Option.map((map) => ({
      map,
      intensity: scene.environmentIntensity,
      rotation: scene.environmentRotation,
    })),
  );
};

const turnMatrix = (turn: Turn): Mat4 =>
  mat4Transpose(mat4MakeRotationFromQuat(quatFromEuler(turn)));

const mirrorSign = (texture: Option.Option<CubeTextureHandle>): number => {
  if (Option.exists(texture, ({ isRenderTargetTexture }) => !isRenderTargetTexture)) {
    return NEG_ONE;
  }
  return ONE;
};

const packEnvironment = (
  texture: Option.Option<CubeTextureHandle>,
  spec: Readonly<{ intensity: number; turn: Turn | undefined; reflectivity: number }>,
): EnvironmentUniforms => {
  const levels = Option.match(texture, {
    onNone: () => ONE,
    onSome: ({ mipLevelCount }) => mipLevelCount,
  });
  let { rotation } = NO_ENVIRONMENT;
  if (Predicate.isNotUndefined(spec.turn)) {
    rotation = turnMatrix(spec.turn);
  }
  return {
    texture,
    params: [spec.intensity, levels - ONE, mirrorSign(texture), spec.reflectivity],
    rotation,
  };
};

const ownTurn = (
  { envMap, envMapRotation }: MaterialDescriptor,
  around: Option.Option<SceneEnvironment>,
): Turn | undefined => {
  if (Option.isSome(around) && Predicate.isUndefined(envMap)) {
    return around.value.rotation;
  }
  return envMapRotation;
};

const ownIntensity = (
  { envMap, envMapIntensity }: MaterialDescriptor,
  around: Option.Option<SceneEnvironment>,
): number => {
  if (Predicate.isNotUndefined(envMap)) {
    return envMapIntensity;
  }
  return Option.match(around, { onNone: () => ONE, onSome: ({ intensity = ONE }) => intensity });
};

/** @hime5 effect-three.renderer.environment.scene */
interface EnvironmentScene {
  readonly input: Pick<SceneRenderInput, "environment" | "scene">;
  readonly store: EnvironmentStore;
}

const litEnvironment = (
  material: MaterialDescriptor,
  { input, store }: EnvironmentScene,
): EnvironmentUniforms => {
  const around = sceneEnvironment(input);
  const { map, node } = environmentSource(material);
  const shared = {
    intensity: ownIntensity(material, around),
    turn: ownTurn(material, around),
    reflectivity: ONE,
  };
  if (Option.isSome(node)) {
    return packEnvironment(Option.none(), shared);
  }
  return map.pipe(
    Option.orElse(() => around.pipe(Option.map((scene): EnvironmentMap => scene.map))),
    Option.flatMap((found) => store.lookup(found, "light")),
    Option.match({
      onNone: () => NO_ENVIRONMENT,
      onSome: (cube) => packEnvironment(Option.some(cube), shared),
    }),
  );
};

export const resolveEnvironment = (
  material: MaterialDescriptor,
  scene: EnvironmentScene,
): EnvironmentUniforms => {
  if (isEnvironmentLit(material.kind)) {
    return litEnvironment(material, scene);
  }
  if (!isMirrorKind(material.kind)) {
    return NO_ENVIRONMENT;
  }
  const around = sceneEnvironment(scene.input);
  const cube = environmentSource(material).map.pipe(
    Option.flatMap((map) => scene.store.lookup(map, "mirror")),
  );
  return packEnvironment(cube, {
    intensity: ONE,
    turn: ownTurn(material, around),
    reflectivity: material.reflectivity,
  });
};
