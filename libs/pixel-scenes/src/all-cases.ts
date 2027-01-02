import { BEND_CASES } from "./bend/index.ts";
import {
  DRAW_CASES,
  MARK_CASES,
  ORDER_CASES,
  RASTER_CASES,
  TARGET_CASES,
  VIEW_CASES,
} from "./drawing/index.ts";
import { CAPTURE_CASES, ENVIRONMENT_CASES } from "./environment/index.ts";
import { LATE_CASES } from "./late-cases.ts";
import {
  AREA_CASES,
  LIGHTING_CASES,
  REACH_CASES,
  SHADOW_CASES,
  SPOT_CASES,
} from "./lights/index.ts";
import {
  FOG_CASES,
  FORMAT_CASES,
  MAP_CASES,
  SLOT_CASES,
  SURFACE_CASES,
} from "./materials/index.ts";
import { BLOCK_CASES, NODE_CASES } from "./nodes/index.ts";
import { GRAPH_CASES, HELPER_CASES } from "./objects/index.ts";
import type { SurfaceCase } from "./scenes.ts";
import { TRAIT_CASES } from "./traits/index.ts";

/** @hime5 effect-three.pixel-match.all-cases */
export const ALL_CASES: readonly SurfaceCase[] = [
  ...SURFACE_CASES,
  ...MAP_CASES,
  ...NODE_CASES,
  ...SLOT_CASES,
  ...TARGET_CASES,
  ...LIGHTING_CASES,
  ...REACH_CASES,
  ...SHADOW_CASES,
  ...ENVIRONMENT_CASES,
  ...DRAW_CASES,
  ...ORDER_CASES,
  ...MARK_CASES,
  ...FOG_CASES,
  ...AREA_CASES,
  ...SPOT_CASES,
  ...TRAIT_CASES,
  ...GRAPH_CASES,
  ...HELPER_CASES,
  ...VIEW_CASES,
  ...CAPTURE_CASES,
  ...RASTER_CASES,
  ...FORMAT_CASES,
  ...BLOCK_CASES,
  ...BEND_CASES,
  ...LATE_CASES,
];
