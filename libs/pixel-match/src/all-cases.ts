import { AREA_CASES, FOG_CASES, SPOT_CASES } from "./area-cases.ts";
import { ENVIRONMENT_CASES, LIGHTING_CASES, REACH_CASES, SHADOW_CASES } from "./lighting-cases.ts";
import { MAP_CASES } from "./map-cases.ts";
import { NODE_CASES } from "./node-cases.ts";
import { POST_CASES } from "./post-cases.ts";
import type { SurfaceCase } from "./scenes.ts";
import { SLOT_CASES } from "./slot-cases.ts";
import { SURFACE_CASES } from "./surface-cases.ts";
import { DRAW_CASES, ORDER_CASES, TARGET_CASES } from "./target-cases.ts";
import {
  GRAPH_CASES,
  HELPER_CASES,
  MARK_CASES,
  TRAIT_CASES,
  VIEW_CASES,
  CAPTURE_CASES,
  RASTER_CASES,
  BEND_CASES,
  BLOCK_CASES,
  FORMAT_CASES,
} from "./trait-cases.ts";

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
  ...POST_CASES,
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
];
