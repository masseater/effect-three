import { ONE } from "@effect-three/core/numbers";
import { Array as EffArray, Effect, Option, Predicate, Record as EffRecord } from "effect";

import type { MaterialDescriptor } from "#/types.ts";

import type { EnvironmentStore, EnvironmentUse } from "./environment-store.ts";
import { sceneEnvironment } from "./environment.ts";
import { environmentSource, isEnvironmentLit, isMirrorKind } from "./material-environment.ts";
import type { EnvironmentMap } from "./material-environment.ts";
import { executeCubeFromMap, executePmremFromMap } from "./pmrem-pass.ts";
import type { PmremRenderHost } from "./pmrem-pass.ts";
import { resolveMutableMaterial } from "./scene-collect.ts";
import { prepareSceneInput } from "./scene-graph-lights.ts";
import type { SceneRenderInput } from "./scene-types.ts";

export { executeCubeCamera } from "./cube-camera-pass.ts";
export { executePmremFromMap, executePmremFromScene } from "./pmrem-pass.ts";
export type { PmremRenderHost } from "./pmrem-pass.ts";

/** @hime5 effect-three.renderer.environment-pass.need */
interface EnvironmentNeed {
  readonly map: EnvironmentMap;
  readonly use: EnvironmentUse;
}

/** @hime5 effect-three.renderer.environment-pass.tree */
interface MaterialTree {
  readonly material?: unknown;
  readonly children?: unknown;
}

const isTree = (value: unknown): value is MaterialTree => Predicate.isObject(value);

const attachedMaterials = ({ material, children }: MaterialTree): readonly unknown[] => {
  const found: unknown[] = [];
  if (EffArray.isArray(material)) {
    found.push(...material);
  } else if (Predicate.isObject(material)) {
    found.push(material);
  }
  if (EffArray.isArray(children)) {
    for (const child of children) {
      if (isTree(child)) {
        found.push(...attachedMaterials(child));
      }
    }
  }
  return found;
};

const environmentUse = ({ kind }: MaterialDescriptor): Option.Option<EnvironmentUse> => {
  if (isEnvironmentLit(kind)) {
    return Option.some("light");
  }
  if (isMirrorKind(kind)) {
    return Option.some("mirror");
  }
  return Option.none();
};

const materialNeed = (material: MaterialDescriptor): Option.Option<EnvironmentNeed> =>
  Option.all({ map: environmentSource(material).map, use: environmentUse(material) });

const collectNeeds = (input: SceneRenderInput): readonly EnvironmentNeed[] => {
  const needs: EnvironmentNeed[] = [];
  const around = sceneEnvironment(input);
  if (Option.isSome(around)) {
    needs.push({ map: around.value.map, use: "light" });
  }
  for (const raw of [...EffRecord.values(input.materials), ...attachedMaterials(input.scene)]) {
    const need = resolveMutableMaterial(raw, input.materials).pipe(Option.flatMap(materialNeed));
    if (Option.isSome(need)) {
      needs.push(need.value);
    }
  }
  return needs;
};

const convert = (
  host: PmremRenderHost,
  { map, use }: EnvironmentNeed,
): ReturnType<typeof executeCubeFromMap> => {
  if (use === "mirror") {
    return executeCubeFromMap(host, map);
  }
  return executePmremFromMap(host, map).pipe(Effect.map(({ texture }) => texture));
};

/** @hime5 effect-three.renderer.environment-pass.backend */
interface ConvertingBackend {
  readonly state: Readonly<{ environments: EnvironmentStore }>;
  readonly renderFullscreenQuad?: unknown;
}

export const makeScenePreparer = (
  { state, renderFullscreenQuad }: ConvertingBackend,
  host: PmremRenderHost,
): ((given: SceneRenderInput) => Effect.Effect<SceneRenderInput>) => {
  if (Predicate.isUndefined(renderFullscreenQuad)) {
    return (given) => Effect.sync(() => prepareSceneInput(given));
  }
  const { environments } = state;
  const prepare = (need: EnvironmentNeed): Effect.Effect<void> =>
    Effect.suspend(() => {
      if (Option.isSome(environments.lookup(need.map, need.use))) {
        return Effect.void;
      }
      return convert(host, need).pipe(
        Effect.flatMap((cube) =>
          Effect.sync(() => {
            environments.keep(need.map, need.use, cube);
          }),
        ),
      );
    });
  return (given) =>
    Effect.suspend(() => {
      const input = prepareSceneInput(given);
      return Effect.forEach(collectNeeds(input), prepare, {
        concurrency: ONE,
        discard: true,
      }).pipe(Effect.as(input));
    });
};
