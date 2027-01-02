import {
  mat4Identity,
  mat4MakeRotationFromQuat,
  mat4Transpose,
  quatFromEuler,
} from "@effect-three/math/math";
import { FLIPPED, LAST_OFFSET, NOTHING, WHOLE } from "@effect-three/numbers";
import { Option, Predicate } from "effect";

import type { EnvironmentMap, EnvironmentStore } from "#/renderer/frame-state/index.ts";
import {
  environmentSource,
  isEnvironmentLit,
  isEnvironmentMap,
  isMirrorKind,
} from "#/renderer/frame-state/index.ts";
import type { SceneEnvironment, SceneRenderInput } from "#/renderer/scene-input/index.ts";
import type { CubeTextureHandle, Mat4, MaterialDescriptor } from "#/types.ts";

/** @hime5 effect-three.renderer.environment.uniforms */
export interface EnvironmentUniforms {
  readonly texture: Option.Option<CubeTextureHandle>;
  readonly params: readonly [number, number, number, number];
  readonly rotation: Mat4;
}

/** @hime5 effect-three.renderer.environment.unlit */
export const NO_ENVIRONMENT: EnvironmentUniforms = {
  texture: Option.none(),
  params: [NOTHING, NOTHING, WHOLE, WHOLE],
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
    return FLIPPED;
  }
  return WHOLE;
};

const packEnvironment = (
  texture: Option.Option<CubeTextureHandle>,
  spec: Readonly<{ intensity: number; turn: Option.Option<Turn>; reflectivity: number }>,
): EnvironmentUniforms => {
  const levels = Option.match(texture, {
    onNone: () => WHOLE,
    onSome: ({ mipLevelCount }) => mipLevelCount,
  });
  return {
    texture,
    params: [spec.intensity, levels - LAST_OFFSET, mirrorSign(texture), spec.reflectivity],
    rotation: Option.match(spec.turn, {
      onNone: () => NO_ENVIRONMENT.rotation,
      onSome: turnMatrix,
    }),
  };
};

const ownTurn = (
  { envMap, envMapRotation }: MaterialDescriptor,
  around: Option.Option<SceneEnvironment>,
): Option.Option<Turn> => {
  if (Option.isSome(around) && Predicate.isUndefined(envMap)) {
    return Option.fromUndefinedOr(around.value.rotation);
  }
  return Option.fromUndefinedOr(envMapRotation);
};

const ownIntensity = (
  { envMap, envMapIntensity }: MaterialDescriptor,
  around: Option.Option<SceneEnvironment>,
): number => {
  if (Predicate.isNotUndefined(envMap)) {
    return envMapIntensity;
  }
  return Option.match(around, {
    onNone: () => WHOLE,
    onSome: ({ intensity = WHOLE }) => intensity,
  });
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
    reflectivity: 1,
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
    intensity: 1,
    turn: ownTurn(material, around),
    reflectivity: material.reflectivity,
  });
};
