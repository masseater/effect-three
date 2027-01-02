import { WHOLE } from "@effect-three/numbers";
import { createDirectRenderPipeline } from "@effect-three/renderer/postprocessing";
import {
  basicMaterial,
  createMeshBasicNodeMaterial,
  standardMaterial,
} from "@effect-three/shading/materials";
import { tslOutput, tslVec4 } from "@effect-three/tsl/tsl";
import { Array as EffArray, Effect, Predicate } from "effect";
import { output, vec4 } from "three/tsl";
import {
  ACESFilmicToneMapping,
  DirectRenderPipeline,
  MeshBasicMaterial,
  MeshBasicNodeMaterial,
  MeshStandardMaterial,
  NoToneMapping,
} from "three/webgpu";

import { ALL_LIGHTS } from "#/materials/index.ts";
import type { SurfaceCase } from "#/scenes.ts";

import { BALL, WALL, WALLED, colorOf, mistOver } from "./walled-box.ts";

type DirectOptions = NonNullable<Parameters<typeof createDirectRenderPipeline>[1]>;

/** @hime5 effect-three.pixel-match.direct-recipe */
interface DirectRecipe {
  readonly name: string;
  readonly surface: Omit<SurfaceCase, "drive" | "name">;
  readonly output?: Readonly<{
    upstream: () => ConstructorParameters<typeof DirectRenderPipeline>[1];
    port: () => DirectOptions["outputNode"];
  }>;
  readonly options?: Omit<DirectOptions, "outputNode">;
  readonly behind?: typeof WALL;
}

/** @hime5 effect-three.pixel-match.direct-look */
const LOOK = {
  exposure: 1.3,
  plainExposure: 1,
  half: 0.5,
  near: 1.8,
  far: 3.6,
} as const;

/** @hime5 effect-three.pixel-match.direct-untouched */
const UNTOUCHED: NonNullable<DirectRecipe["output"]> = { upstream: () => output, port: tslOutput };

const makeUpstream = (
  { output: shown = UNTOUCHED, options = {} }: DirectRecipe,
  renderer: ConstructorParameters<typeof DirectRenderPipeline>[0],
): DirectRenderPipeline => {
  const pipeline = new DirectRenderPipeline(renderer, shown.upstream());
  pipeline.outputColorTransform = options.outputColorTransform ?? true;
  return pipeline;
};

const directCase = ({
  output: shown = UNTOUCHED,
  options = {},
  ...recipe
}: DirectRecipe): SurfaceCase => ({
  ...recipe.surface,
  name: `drawn directly, ${recipe.name}`,
  drive: {
    upstream: (renderer, scene, camera): void => {
      renderer.toneMapping = ACESFilmicToneMapping;
      renderer.toneMappingExposure = LOOK.exposure;
      renderer.dithering = options.dithering ?? false;
      if (Predicate.isNotUndefined(recipe.behind)) {
        scene.background = colorOf(recipe.behind);
      }
      makeUpstream({ ...recipe, output: shown, options }, renderer).render(scene, camera);
      renderer.toneMapping = NoToneMapping;
      renderer.toneMappingExposure = LOOK.plainExposure;
      renderer.dithering = false;
    },
    port: (renderer, input) =>
      Effect.andThen(
        renderer.setToneMapping("aces-filmic", LOOK.exposure),
        createDirectRenderPipeline(renderer, {
          ...options,
          outputNode: shown.port(),
        }).render(input),
      ).pipe(Effect.ensuring(renderer.setToneMapping("none", LOOK.plainExposure))),
  },
});

/** @hime5 effect-three.pixel-match.direct-solid */
const SOLID: DirectRecipe["surface"] = {
  upstream: () => new MeshStandardMaterial({ color: colorOf(BALL) }),
  port: (id) => standardMaterial({ id, color: BALL }),
  lights: ALL_LIGHTS,
  hasFloor: true,
};

const faint = (premultipliedAlpha: boolean): DirectRecipe["surface"] => {
  const look = { transparent: true, opacity: LOOK.half, premultipliedAlpha };
  return {
    upstream: () => new MeshBasicMaterial({ ...look, color: colorOf(BALL) }),
    port: (id) => basicMaterial({ ...look, id, color: BALL }),
    lights: [],
    wash: { color: WALL, alpha: LOOK.half },
  };
};

/** @hime5 effect-three.pixel-match.direct-recipes */
const RECIPES: readonly DirectRecipe[] = [
  { name: "a lit ball", surface: SOLID },
  { name: "a dithered ball", surface: SOLID, options: { dithering: true } },
  { name: "a ball left linear", surface: SOLID, options: { outputColorTransform: false } },
  {
    name: "a ball with swapped colors",
    surface: SOLID,
    output: {
      upstream: () => vec4(output.bgr, output.a),
      port: () => tslVec4(tslOutput().zyx, tslOutput().ww),
    },
  },
  {
    name: "a ball in fog",
    surface: {
      ...SOLID,
      fog: mistOver(LOOK.near, LOOK.far),
    },
  },
  { name: "a faint ball", surface: faint(false) },
  { name: "a faint premultiplied ball", surface: faint(true) },
  { name: "a faint dithered ball", surface: faint(true), options: { dithering: true } },
  { name: "a box before a wall", surface: WALLED, behind: WALL },
  { name: "a smoothed ball", surface: { ...SOLID, isSmoothed: true } },
  { name: "a smoothed box before a wall", surface: { ...WALLED, isSmoothed: true }, behind: WALL },
  {
    name: "a ball with its own fragment",
    surface: {
      upstream: () =>
        Object.assign(new MeshBasicNodeMaterial(), {
          fragmentNode: vec4(WALL.red, WALL.green, WALL.blue, WHOLE),
        }),
      port: (id) =>
        createMeshBasicNodeMaterial({
          id,
          fragmentNode: tslVec4(WALL.red, WALL.green, WALL.blue, WHOLE),
        }).toDescriptor(),
      lights: [],
    },
  },
];

/** @hime5 effect-three.pixel-match.direct-cases */
export const DIRECT_CASES: readonly SurfaceCase[] = EffArray.map(directCase)(RECIPES);
