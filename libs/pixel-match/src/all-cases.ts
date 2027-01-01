import { Array as EffArray } from "effect";

import { COLOR_CASES } from "./color-cases.ts";
import { ENVIRONMENT_CASES, LIGHTING_CASES, REACH_CASES, SHADOW_CASES } from "./lighting-cases.ts";
import { MATH_CASES } from "./math-cases.ts";
import { nodeSurface } from "./node-case.ts";
import { POST_CASES } from "./post-cases.ts";
import type { SurfaceCase } from "./scenes.ts";
import { SLOT_CASES } from "./slot-cases.ts";
import { SURFACE_CASES } from "./surface-cases.ts";
import { DRAW_CASES, ORDER_CASES, TARGET_CASES } from "./target-cases.ts";

/** @hime5 effect-three.pixel-match.all-cases */
export const ALL_CASES: readonly SurfaceCase[] = [
  ...SURFACE_CASES,
  ...EffArray.map(nodeSurface)(MATH_CASES),
  ...EffArray.map(nodeSurface)(COLOR_CASES),
  ...SLOT_CASES,
  ...TARGET_CASES,
  ...LIGHTING_CASES,
  ...REACH_CASES,
  ...SHADOW_CASES,
  ...ENVIRONMENT_CASES,
  ...DRAW_CASES,
  ...ORDER_CASES,
  ...POST_CASES,
];
