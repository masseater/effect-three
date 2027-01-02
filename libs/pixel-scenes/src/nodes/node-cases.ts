import { Array as EffArray } from "effect";

import { nodeSurface } from "#/node-case.ts";
import type { SurfaceCase } from "#/scenes.ts";

import { COLOR_CASES } from "./color-cases.ts";
import { MATH_CASES } from "./math-cases.ts";
import { TRANSMISSION_CASES } from "./transmission-cases.ts";

/** @hime5 effect-three.pixel-match.node-cases */
export const NODE_CASES: readonly SurfaceCase[] = [
  ...EffArray.map(nodeSurface)(MATH_CASES),
  ...EffArray.map(nodeSurface)(COLOR_CASES),
  ...TRANSMISSION_CASES,
];
