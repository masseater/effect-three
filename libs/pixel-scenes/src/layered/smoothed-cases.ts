import { createMeshBasicNodeMaterial } from "@effect-three/shading/materials";
import { tslFloat, tslShapeCircle, tslUv } from "@effect-three/tsl/tsl";
import { Array as EffArray } from "effect";
import { shapeCircle, uv } from "three/tsl";
import { Color, MeshBasicNodeMaterial } from "three/webgpu";

import { automatic, boxed, tinted } from "./clear-steps.ts";
import type { DrawnBox } from "./clear-steps.ts";
import { covered } from "./covered-sheets.ts";
import type { CoveredSheet } from "./covered-sheets.ts";
import { flatCase } from "./flat-case.ts";
import type { ClearedRecipe } from "./flat-case.ts";

type SurfaceCase = ReturnType<typeof flatCase>;

/** @hime5 effect-three.pixel-match.smoothed-samples */
const SAMPLES = 4;

/** @hime5 effect-three.pixel-match.smoothed-tint */
const TINT = { red: 0.2, green: 0.45, blue: 0.3 } as const;

/** @hime5 effect-three.pixel-match.smoothed-near-box */
const NEAR_BOX: DrawnBox = {
  id: "smoothed near box",
  size: 1.2,
  color: { red: 0.9, green: 0.5, blue: 0.1 },
};

/** @hime5 effect-three.pixel-match.smoothed-far-box */
const FAR_BOX: DrawnBox = {
  id: "smoothed far box",
  size: 1.4,
  color: { red: 0.1, green: 0.3, blue: 0.9 },
};

/** @hime5 effect-three.pixel-match.smoothed-fades */
const FADE = { upstream: uv().x, port: tslFloat(tslUv().x) } as const;

/** @hime5 effect-three.pixel-match.smoothed-cuts */
const CUT = {
  slant: { x: 0.8, y: 0.6, constant: 0.3 },
  top: { x: 0.2, y: -0.98, constant: 0.37 },
} as const;

/** @hime5 effect-three.pixel-match.covered-sheets */
const SHEETS: readonly CoveredSheet[] = [
  { id: "a sheet covered by opacity", ...FADE },
  { id: "a sheet covered after an alpha test", alphaTest: 0.43, ...FADE },
  { id: "a covered circle", upstream: shapeCircle(uv()), port: tslShapeCircle(tslUv()) },
  { id: "a covered cut", cuts: [CUT.slant, CUT.top] },
  { id: "a covered cut where planes meet", cuts: [CUT.slant, CUT.top], clipIntersection: true },
  { id: "a plain cut", cuts: [CUT.slant, CUT.top], alphaToCoverage: false },
];

const recipesOf = (sheet: CoveredSheet): readonly ClearedRecipe[] => [
  { name: sheet.id, samples: SAMPLES, steps: [tinted(TINT), covered(sheet)] },
  {
    name: `${sheet.id} in one sample`,
    steps: [tinted(TINT), covered({ ...sheet, id: `${sheet.id} once` })],
  },
];

/** @hime5 effect-three.pixel-match.smoothed-recipes */
const RECIPES: readonly ClearedRecipe[] = [
  { name: "a smoothed box", samples: SAMPLES, steps: [tinted(TINT), boxed(NEAR_BOX)] },
  {
    name: "a smoothed box drawn over another",
    samples: SAMPLES,
    steps: [
      tinted(TINT),
      boxed(NEAR_BOX),
      automatic({ color: false, depth: false }),
      boxed(FAR_BOX),
    ],
  },
  {
    name: "the depth of a smoothed box",
    samples: SAMPLES,
    part: "depth",
    steps: [boxed(NEAR_BOX)],
  },
  ...EffArray.flatMap(recipesOf)(SHEETS),
];

const { red, green, blue } = NEAR_BOX.color;

/** @hime5 effect-three.pixel-match.smoothed-cases */
export const SMOOTHED_CASES: readonly SurfaceCase[] = [
  ...EffArray.map(flatCase)(RECIPES),
  {
    name: "a ball on a smoothed screen",
    upstream: () => new MeshBasicNodeMaterial({ color: new Color(red, green, blue) }),
    port: (id) => createMeshBasicNodeMaterial({ id, color: NEAR_BOX.color }).toDescriptor(),
    lights: [],
    isSmoothed: true,
  },
];
