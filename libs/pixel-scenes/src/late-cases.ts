import { BACKDROP_CASES } from "./backdrop/index.ts";
import {
  COPIED_CASES,
  COPIED_DEPTH_CASES,
  EXTERNAL_CASES,
  HTML_CASES,
  LIVE_CASES,
} from "./borrowed/index.ts";
import { CHOSEN_ORDER_CASES } from "./drawing/index.ts";
import { DISTANCE_CASES } from "./environment/index.ts";
import {
  BUNDLE_CASES,
  CLEARED_CASES,
  DEPTH_CUBE_CASES,
  DRAWN_CASES,
  OUTPUT_CASES,
  QUAD_CASES,
  SMOOTHED_CASES,
  UNROLLED_CASES,
  VOLUME_CASES,
  WASHED_CASES,
} from "./layered/index.ts";
import { LOADED_CASES } from "./loaded/index.ts";
import { CLIP_CASES } from "./objects/index.ts";
import { DIRECT_CASES, POST_CASES, TONE_CASES } from "./post/index.ts";
import type { SurfaceCase } from "./scenes.ts";
import { BLEND_CASES, SWAPPED_CASES, VERTEX_CASES } from "./vertices/index.ts";

/** @hime5 effect-three.pixel-match.late-cases */
export const LATE_CASES: readonly SurfaceCase[] = [
  ...COPIED_CASES,
  ...COPIED_DEPTH_CASES,
  ...EXTERNAL_CASES,
  ...LIVE_CASES,
  ...VOLUME_CASES,
  ...DRAWN_CASES,
  ...CLEARED_CASES,
  ...UNROLLED_CASES,
  ...POST_CASES,
  ...LOADED_CASES,
  ...VERTEX_CASES,
  ...SWAPPED_CASES,
  ...DEPTH_CUBE_CASES,
  ...CLIP_CASES,
  ...CHOSEN_ORDER_CASES,
  ...SMOOTHED_CASES,
  ...WASHED_CASES,
  ...OUTPUT_CASES,
  ...BUNDLE_CASES,
  ...QUAD_CASES,
  ...BACKDROP_CASES,
  ...TONE_CASES,
  ...DISTANCE_CASES,
  ...BLEND_CASES,
  ...HTML_CASES,
  ...DIRECT_CASES,
];
