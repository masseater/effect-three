import { LOADED_CASES } from "./loaded/index.ts";
import { POST_CASES } from "./post/index.ts";
import type { SurfaceCase } from "./scenes.ts";
import { SWAPPED_CASES, VERTEX_CASES } from "./vertices/index.ts";

/** @hime5 effect-three.pixel-match.late-cases */
export const LATE_CASES: readonly SurfaceCase[] = [
  ...POST_CASES,
  ...LOADED_CASES,
  ...VERTEX_CASES,
  ...SWAPPED_CASES,
];
