import { Array as EffArray, Effect, Option, Predicate, Record as EffRecord } from "effect";

import type {
  EnvironmentMap,
  EnvironmentStore,
  EnvironmentUse,
} from "#/renderer/frame-state/index.ts";
import { environmentSource, isEnvironmentLit, isMirrorKind } from "#/renderer/frame-state/index.ts";
import { resolveMutableMaterial } from "#/renderer/scene-collect/index.ts";
import type { SceneRenderInput } from "#/renderer/scene-input/index.ts";
import type { MaterialDescriptor } from "#/types.ts";

import { makeBackdropBlurs } from "./backdrop-blur.ts";
import { backdropNeed, makeBackdrops } from "./backdrop.ts";
import { sceneEnvironment } from "./environment.ts";
import { executeCubeFromMap, executePmremFromMap } from "./pmrem-pass.ts";
import type { PmremRenderHost } from "./pmrem-pass.ts";
import { prepareSceneInput } from "./scene-graph-lights.ts";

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

const isTree = Predicate.compose(
  Predicate.isObjectKeyword,
  (value): value is MaterialTree => "material" in value || "children" in value,
);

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

const sceneNeeds = (input: SceneRenderInput): EnvironmentNeed[] => {
  const needs: EnvironmentNeed[] = [];
  const around = sceneEnvironment(input);
  if (Option.isSome(around)) {
    needs.push({ map: around.value.map, use: "light" });
  }
  const backdrop = backdropNeed(input);
  if (Option.isSome(backdrop) && !backdrop.value.isBlurred) {
    needs.push({ map: backdrop.value.map, use: "mirror" });
  }
  return needs;
};

const collectNeeds = (input: SceneRenderInput): readonly EnvironmentNeed[] => {
  const needs = sceneNeeds(input);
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
  const { environments } = state;
  const blurs = makeBackdropBlurs(host);
  const withBackdrop = makeBackdrops({ environments, blurred: blurs.lookup });
  if (Predicate.isUndefined(renderFullscreenQuad)) {
    return (given) => Effect.sync(() => withBackdrop(prepareSceneInput(given)));
  }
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
  const prepareBlur = (input: SceneRenderInput): Effect.Effect<void> =>
    backdropNeed(input).pipe(
      Option.filter(({ isBlurred }) => isBlurred),
      Option.match({ onNone: () => Effect.void, onSome: blurs.prepare }),
    );
  return (given) =>
    Effect.suspend(() => {
      const input = prepareSceneInput(given);
      return Effect.forEach(collectNeeds(input), prepare, {
        concurrency: 1,
        discard: true,
      }).pipe(
        Effect.andThen(prepareBlur(input)),
        Effect.andThen(Effect.sync(() => withBackdrop(input))),
      );
    });
};
