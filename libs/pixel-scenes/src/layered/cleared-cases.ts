import { Array as EffArray } from "effect";

import { automatic, boxed, cleared, clearedTo, tinted } from "./clear-steps.ts";
import type { DrawnBox } from "./clear-steps.ts";
import { cubeCase, TINT } from "./cleared-cube.ts";
import { flatCase } from "./flat-case.ts";
import type { ClearedRecipe } from "./flat-case.ts";
import { washed } from "./wash-step.ts";

type SurfaceCase = ReturnType<typeof flatCase>;

/** @hime5 effect-three.pixel-match.cleared-near-box */
const NEAR_BOX: DrawnBox = {
  id: "near box",
  size: 1.2,
  color: { red: 0.9, green: 0.4, blue: 0.1 },
};

/** @hime5 effect-three.pixel-match.cleared-far-box */
const FAR_BOX: DrawnBox = { id: "far box", size: 0.9, color: { red: 0.1, green: 0.3, blue: 0.9 } };

/** @hime5 effect-three.pixel-match.cleared-recipes */
const RECIPES: readonly ClearedRecipe[] = [
  { name: "a cleared target", steps: [tinted(TINT), cleared({})] },
  {
    name: "a box over a kept picture",
    steps: [washed("kept"), automatic({ color: false }), boxed(NEAR_BOX)],
  },
  {
    name: "a box behind kept depth",
    steps: [
      tinted(TINT),
      boxed(NEAR_BOX),
      cleared({ depth: false, stencil: false }),
      automatic({ depth: false }),
      boxed({ ...NEAR_BOX, id: "wide box", size: 1.6 }),
      boxed(FAR_BOX),
    ],
  },
  {
    name: "a box after cleared depth",
    steps: [
      boxed(NEAR_BOX),
      cleared({ color: false }),
      automatic({ color: false, depth: false }),
      boxed(FAR_BOX),
    ],
  },
  {
    name: "a box cut by clear depth",
    steps: [tinted(TINT), clearedTo({ depth: 0.955 }), boxed(NEAR_BOX)],
  },
  {
    name: "a box through cleared stencil",
    stencil: true,
    steps: [
      tinted(TINT),
      clearedTo({ stencil: 3 }),
      boxed({ ...NEAR_BOX, id: "open box", stencilRef: 3 }),
      automatic({ color: false, stencil: false }),
      boxed({ ...FAR_BOX, id: "shut box", stencilRef: 2 }),
    ],
  },
  {
    name: "a target drawn before its depth was cleared",
    steps: [automatic({ depth: false }), tinted(TINT), boxed(NEAR_BOX)],
  },
];

/** @hime5 effect-three.pixel-match.cleared-cases */
export const CLEARED_CASES: readonly SurfaceCase[] = [
  ...EffArray.map(flatCase)(RECIPES),
  cubeCase("a cleared cube"),
];
