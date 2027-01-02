import { WHOLE } from "@effect-three/numbers";
import { normalMaterial } from "@effect-three/shading/materials";
import { Array as EffArray } from "effect";
import { MeshNormalNodeMaterial, Vector2 } from "three/webgpu";

import type { SurfaceCase } from "#/scenes.ts";
import { ball, combed, shaped } from "#/traits/index.ts";

import { formulaSurface, portTexture, tilted, upstreamTexture } from "./bend-formula.ts";
import type { BendFormula } from "./bend-formula.ts";
import { FRAMES, TANGENTS } from "./bend-frames.ts";
import { BENDS } from "./bend-maps.ts";
import { MATRICES, PLACES } from "./bend-places.ts";

/** @hime5 effect-three.pixel-match.bend-cases.sample-table */
const SAMPLE = { half: 0.5 } as const;

const onShape = (
  formulas: readonly BendFormula[],
  name: string,
  build: typeof ball,
): readonly SurfaceCase[] =>
  EffArray.flatMap((formula: BendFormula) => [
    shaped(formulaSurface(formula), name, tilted(build)),
    shaped(
      formulaSurface({ ...formula, name: `${formula.name} on both sides`, isDouble: true }),
      name,
      tilted(build),
    ),
  ])(formulas);

const pairCase = (isFaceted: boolean): SurfaceCase => ({
  name: `two channel normal map, facets ${String(isFaceted)}`,
  upstream: () =>
    Object.assign(
      new MeshNormalNodeMaterial({
        normalMap: upstreamTexture(true),
        normalScale: new Vector2(SAMPLE.half, WHOLE),
      }),
      { flatShading: isFaceted },
    ),
  port: (id) =>
    normalMaterial({
      id,
      normalMap: portTexture(true),
      normalScale: { x: 0.5, y: 1 },
      flatShading: isFaceted,
    }),
  lights: [],
});

/** @hime5 effect-three.pixel-match.bend-cases */
export const BEND_CASES: readonly SurfaceCase[] = [
  ...onShape([...TANGENTS, ...FRAMES, ...BENDS], "a combed ring", combed),
  ...onShape([...FRAMES, ...PLACES, ...MATRICES, ...BENDS], "a tilted ball", ball),
  ...EffArray.map((formula: BendFormula) =>
    shaped(
      formulaSurface({ ...formula, name: `${formula.name} on facets`, isFaceted: true }),
      "a tilted ball",
      tilted(ball),
    ),
  )([...FRAMES, ...BENDS]),
  pairCase(false),
  pairCase(true),
];
