import { createMeshBasicNodeMaterial } from "@effect-three/shading/materials";
import { boxGeometry } from "@effect-three/spatial/geometry";
import { createMesh, createSceneHandle } from "@effect-three/spatial/scene";
import { tslNormalWorldGeometry } from "@effect-three/tsl/tsl";
import { Array as EffArray, Effect, Record as EffRecord } from "effect";
import { normalWorldGeometry } from "three/tsl";
import {
  BoxGeometry,
  Color,
  Mesh,
  MeshBasicNodeMaterial,
  PMREMGenerator,
  Scene,
  UVMapping,
} from "three/webgpu";

import { PORT_SOURCES, UPSTREAM_SOURCES, portSheet } from "#/environment/index.ts";
import { boxed, flatCase } from "#/layered/index.ts";
import type { ClearedStep } from "#/layered/index.ts";

import { NO_TURN, PORT_VIEW, portCamera, upstreamCamera } from "./backdrop-views.ts";

type PortScene = NonNullable<Parameters<typeof createSceneHandle>[0]>;

/** @hime5 effect-three.pixel-match.backdrop-recipe */
interface BackdropRecipe {
  readonly name: string;
  readonly upstream: () => Pick<Scene, "background" | "backgroundNode"> | Readonly<object>;
  readonly port: () => PortScene;
  readonly intensity?: number;
  readonly blur?: number;
  readonly turn?: Readonly<{ x: number; y: number; zz: number }>;
  readonly isFlatView?: boolean;
}

/** @hime5 effect-three.pixel-match.backdrop-box */
const BOX = { size: 0.6, color: { red: 0.8, green: 0.2, blue: 0.1 } } as const;

/** @hime5 effect-three.pixel-match.backdrop-wall */
const WALL = { red: 0.2, green: 0.5, blue: 0.7 } as const;

/** @hime5 effect-three.pixel-match.backdrop-half */
const HALF_WAY = 0.5;

/** @hime5 effect-three.pixel-match.backdrop-plain */
const PLAIN = { intensity: 1, blur: 0 } as const;

const upstreamScene = ({
  upstream,
  intensity = PLAIN.intensity,
  blur = PLAIN.blur,
  turn = NO_TURN,
}: BackdropRecipe): Scene => {
  const scene = new Scene();
  scene.backgroundIntensity = intensity;
  scene.backgroundBlurriness = blur;
  scene.backgroundRotation.set(turn.x, turn.y, turn.zz);
  const { red, green, blue } = BOX.color;
  const material = new MeshBasicNodeMaterial({ color: new Color(red, green, blue) });
  scene.add(new Mesh(new BoxGeometry(BOX.size, BOX.size, BOX.size), material));
  return Object.assign(scene, upstream());
};

const portScene = ({
  port,
  intensity = PLAIN.intensity,
  blur = PLAIN.blur,
  turn = NO_TURN,
}: BackdropRecipe): ReturnType<typeof createSceneHandle> => {
  const scene = createSceneHandle({
    ...port(),
    backgroundIntensity: intensity,
    backgroundBlurriness: blur,
    backgroundRotation: { ...turn, order: "XYZ" },
  });
  scene.add(
    createMesh(
      boxGeometry({ width: BOX.size, height: BOX.size, depth: BOX.size }),
      createMeshBasicNodeMaterial({ color: BOX.color }),
    ),
  );
  return scene;
};

const backdropStep = (recipe: BackdropRecipe): ClearedStep => {
  const { isFlatView = false } = recipe;
  return {
    upstream: (renderer): void => {
      renderer.render(upstreamScene(recipe), upstreamCamera(isFlatView));
    },
    port: (renderer) =>
      renderer.renderScene({
        scene: portScene(recipe),
        camera: portCamera(isFlatView),
        materials: {},
      }),
  };
};

const backdropCase = (recipe: BackdropRecipe): ReturnType<typeof flatCase> =>
  flatCase({ name: `background, ${recipe.name}`, steps: [backdropStep(recipe)] });

/** @hime5 effect-three.pixel-match.backdrop-turned */
const TURNED = { x: 0.3, y: 0.9, zz: -0.2 } as const;

/** @hime5 effect-three.pixel-match.backdrop-dimmed */
const DIMMED = 0.6;

const cubeBehind: Pick<BackdropRecipe, "port" | "upstream"> = {
  upstream: () => ({ background: UPSTREAM_SOURCES.cube() }),
  port: () => ({ background: PORT_SOURCES.cube }),
};

const sheetBehind: Pick<BackdropRecipe, "port" | "upstream"> = {
  upstream: () => ({ background: UPSTREAM_SOURCES.sheet() }),
  port: () => ({ background: PORT_SOURCES.sheet }),
};

const wallBehind: Pick<BackdropRecipe, "port" | "upstream"> = {
  upstream: () => ({ background: new Color(WALL.red, WALL.green, WALL.blue) }),
  port: () => ({ background: WALL }),
};

const clearsItself = (isAutomatic: boolean): ClearedStep => ({
  upstream: (renderer): void => {
    renderer.autoClear = isAutomatic;
  },
  port: (renderer) => renderer.setAutoClear(isAutomatic),
});

/** @hime5 effect-three.pixel-match.backdrop-drawn-before */
const DRAWN_BEFORE = {
  id: "before",
  size: 1.2,
  color: { red: 0.9, green: 0.9, blue: 0.1 },
} as const;

const prefilteredStep = (blur: number): ClearedStep => ({
  upstream: (renderer): void => {
    const { texture } = new PMREMGenerator(renderer).fromEquirectangular(UPSTREAM_SOURCES.sheet());
    const recipe = { name: "", ...sheetBehind, blur };
    renderer.render(
      upstreamScene({ ...recipe, upstream: () => ({ background: texture }) }),
      upstreamCamera(false),
    );
  },
  port: (renderer) =>
    renderer.pmremFromEquirectangular(portSheet("equirectangular-reflection")).pipe(
      Effect.flatMap(({ texture }) =>
        renderer.renderScene({
          scene: portScene({
            name: "",
            ...sheetBehind,
            blur,
            port: () => ({ background: texture }),
          }),
          camera: PORT_VIEW,
          materials: {},
        }),
      ),
    ),
});

/** @hime5 effect-three.pixel-match.backdrop-blurs */
const PREFILTERED_BLURS = { sharp: 0, soft: 0.4 } as const;

/** @hime5 effect-three.pixel-match.backdrop-prefiltered-cases */
const PREFILTERED_CASES = EffArray.map(
  ([name, blur]: readonly [string, number]): ReturnType<typeof flatCase> =>
    flatCase({ name: `background, prefiltered ${name}`, steps: [prefilteredStep(blur)] }),
)(EffRecord.toEntries(PREFILTERED_BLURS));

const imageBehind: Pick<BackdropRecipe, "port" | "upstream"> = {
  upstream: () => ({ background: Object.assign(UPSTREAM_SOURCES.sheet(), { mapping: UVMapping }) }),
  port: () => ({ background: { ...PORT_SOURCES.sheet, mapping: "uv" } }),
};

const nodeBehind: Pick<BackdropRecipe, "port" | "upstream"> = {
  upstream: () => ({ backgroundNode: normalWorldGeometry.mul(HALF_WAY).add(HALF_WAY) }),
  port: () => ({ backgroundNode: tslNormalWorldGeometry().mul(HALF_WAY).add(HALF_WAY) }),
};

/** @hime5 effect-three.pixel-match.backdrop-cases */
export const BACKDROP_CASES = [
  flatCase({
    name: "background, one color over an earlier picture",
    steps: [
      boxed(DRAWN_BEFORE),
      clearsItself(false),
      backdropStep({ name: "", ...wallBehind }),
      clearsItself(true),
    ],
  }),
  ...PREFILTERED_CASES,
  ...EffArray.map(backdropCase)([
    { name: "one color", ...wallBehind },
    { name: "cube", ...cubeBehind },
    { name: "cube turned and dimmed", ...cubeBehind, turn: TURNED, intensity: DIMMED },
    { name: "cube seen by a flat view", ...cubeBehind, isFlatView: true },
    { name: "panorama", ...sheetBehind },
    { name: "panorama turned and dimmed", ...sheetBehind, turn: TURNED, intensity: DIMMED },
    { name: "cube slightly blurred", ...cubeBehind, blur: 0.1 },
    { name: "cube blurred", ...cubeBehind, blur: 0.5, turn: TURNED },
    { name: "panorama blurred", ...sheetBehind, blur: 0.3 },
    { name: "panorama washed out", ...sheetBehind, blur: 1 },
    { name: "image", ...imageBehind },
    { name: "node", ...nodeBehind, intensity: DIMMED },
  ]),
];
