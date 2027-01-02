import { LAST_OFFSET, NOTHING, WHOLE } from "@effect-three/numbers";
import {
  tslCubeTexture,
  tslFloat,
  tslFn,
  tslScreenUV,
  tslTexture,
  tslTextureMatrix,
  tslVec2,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import type { tslUniform } from "@effect-three/tsl/tsl";
import { Option, Predicate } from "effect";

import { resolveVec4TslExpr } from "#/postprocessing/index.ts";
import {
  environmentTexture,
  isEnvironmentMap,
  isPrefiltered,
} from "#/renderer/frame-state/index.ts";
import type { EnvironmentMap, EnvironmentStore } from "#/renderer/frame-state/index.ts";
import { isMutableSceneGraph } from "#/renderer/scene-input/index.ts";
import type { SceneRenderInput } from "#/renderer/scene-input/index.ts";
import type { CubeTextureHandle } from "#/types.ts";

import { cubicCube } from "./cubic-cube.ts";

export type LiveScene = Extract<SceneRenderInput["scene"], Readonly<{ backgroundNode: unknown }>>;

const isAround = (map: EnvironmentMap): boolean => {
  const texture = environmentTexture(map);
  return texture.kind === "cube" || texture.mapping !== "uv";
};

export const liveScene = ({ scene }: SceneRenderInput): Option.Option<LiveScene> => {
  if (isMutableSceneGraph(scene) && "backgroundNode" in scene) {
    return Option.some(scene);
  }
  return Option.none();
};

/** @hime5 effect-three.renderer.backdrop.need */
interface BackdropNeed {
  readonly scene: LiveScene;
  readonly map: EnvironmentMap;
  readonly blurriness: number;
  readonly isBlurred: boolean;
}

const isBlurred = ({ backgroundBlurriness }: LiveScene, map: EnvironmentMap): boolean => {
  const texture = environmentTexture(map);
  return backgroundBlurriness > NOTHING && !(texture.kind === "cube" && isPrefiltered(texture));
};

const aroundMap = (scene: LiveScene): Option.Option<EnvironmentMap> =>
  Option.some(scene).pipe(
    Option.filter(({ backgroundNode }) => Option.isNone(backgroundNode)),
    Option.flatMap(({ background }) => background),
    Option.filter(isEnvironmentMap),
    Option.filter(isAround),
  );

export const backdropNeed = (input: SceneRenderInput): Option.Option<BackdropNeed> =>
  liveScene(input).pipe(
    Option.flatMap((scene) =>
      aroundMap(scene).pipe(
        Option.map((map) => ({
          scene,
          map,
          blurriness: scene.backgroundBlurriness,
          isBlurred: isBlurred(scene, map),
        })),
      ),
    ),
  );

/** @hime5 effect-three.renderer.backdrop.source */
export interface BackdropSource {
  readonly key: object;
  readonly shade: (
    turned: ReturnType<typeof tslVec3>,
    blurriness: ReturnType<typeof tslUniform<number>>,
  ) => ReturnType<typeof tslVec4>;
}

const flatSource = (map: EnvironmentMap): BackdropSource => {
  const texture = environmentTexture(map);
  const screen = tslScreenUV();
  const upright = tslVec3(screen.x, tslVec2(screen).y.oneMinus(), WHOLE);
  return {
    key: texture,
    shade: () => tslVec4(tslTexture(texture, tslTextureMatrix(texture).mul(upright).xy)),
  };
};

/** @hime5 effect-three.renderer.backdrop.stores */
export interface BackdropStores {
  readonly environments: EnvironmentStore;
  readonly blurred: (scene: object) => Option.Option<CubeTextureHandle>;
}

const shadeCube =
  (cube: CubeTextureHandle): BackdropSource["shade"] =>
  (turned, blurriness) => {
    if (!isPrefiltered(cube)) {
      return tslVec4(tslCubeTexture(cube, turned));
    }
    const sharp = tslFloat(blurriness).oneMinus();
    const level = sharp
      .mul(sharp)
      .oneMinus()
      .mul(cube.mipLevelCount - LAST_OFFSET);
    return tslVec4(tslCubeTexture(cube, turned).level(level).rgb, WHOLE);
  };

const shadeBlurred =
  (cube: CubeTextureHandle): BackdropSource["shade"] =>
  (turned) => {
    const smooth = tslFn(() => cubicCube(tslCubeTexture(cube), turned, cube.width));
    return tslVec4(smooth(), WHOLE);
  };

const aroundSource = (
  scene: LiveScene,
  map: EnvironmentMap,
  { environments, blurred }: BackdropStores,
): Option.Option<BackdropSource> => {
  if (isBlurred(scene, map)) {
    return blurred(scene).pipe(Option.map((cube) => ({ key: cube, shade: shadeBlurred(cube) })));
  }
  return environments
    .lookup(map, "mirror")
    .pipe(Option.map((cube) => ({ key: cube, shade: shadeCube(cube) })));
};

export const sourceOf = (
  scene: LiveScene,
  stores: BackdropStores,
): Option.Option<BackdropSource> => {
  if (Option.isSome(scene.backgroundNode)) {
    return scene.backgroundNode.pipe(
      Option.filter(Predicate.isObjectKeyword),
      Option.map((node) => ({ key: node, shade: () => resolveVec4TslExpr(node) })),
    );
  }
  return scene.background.pipe(
    Option.filter(isEnvironmentMap),
    Option.flatMap((map) => {
      if (!isAround(map)) {
        return Option.some(flatSource(map));
      }
      return aroundSource(scene, map, stores);
    }),
  );
};
