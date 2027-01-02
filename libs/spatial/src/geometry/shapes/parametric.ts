import { vec3Cross, vec3Normalize, vec3Sub, vec3ToArray } from "@effect-three/math/math";
import { NOTHING, STEP } from "@effect-three/numbers";
import { Array as EffArray } from "effect";

import type { BufferGeometry, Vec3 } from "#/types.ts";

import { assembleSurface } from "./assemble.ts";
import { surfaceGridCorners } from "./surface-grid.ts";

/** @hime5 effect-three.geometry.parametric.default-segments */
const DEFAULT_SEGMENTS = 8;

/** @hime5 effect-three.geometry.parametric.nudge */
const NUDGE = 0.00001;

/** @hime5 effect-three.geometry.parametric.surface */
type Surface = (across: number, down: number) => Vec3;

/** @hime5 effect-three.geometry.parametric.spot */
interface Spot {
  readonly across: number;
  readonly down: number;
}

const slopeAt = (along: (ratio: number) => Vec3, ratio: number): Vec3 => {
  if (ratio - NUDGE >= NOTHING) {
    return vec3Sub(along(ratio), along(ratio - NUDGE));
  }
  return vec3Sub(along(ratio + NUDGE), along(ratio));
};

const normalAt = (surface: Surface, across: number, down: number): readonly number[] => {
  const slopeAcross = slopeAt((ratio) => surface(ratio, down), across);
  const slopeDown = slopeAt((ratio) => surface(across, ratio), down);
  return vec3ToArray(vec3Normalize(vec3Cross(slopeAcross, slopeDown)));
};

export const parametricGeometry = (
  surface: Surface,
  slices = DEFAULT_SEGMENTS,
  stacks = DEFAULT_SEGMENTS,
): BufferGeometry => {
  const spots = EffArray.flatMap((down: number) =>
    EffArray.makeBy(slices + STEP, (col) => ({ across: col / slices, down })),
  )(EffArray.makeBy(stacks + STEP, (row) => row / stacks));
  return assembleSurface({
    places: EffArray.flatMap(({ across, down }: Spot) => vec3ToArray(surface(across, down)))(spots),
    normals: EffArray.flatMap(({ across, down }: Spot) => normalAt(surface, across, down))(spots),
    uvs: EffArray.flatMap(({ across, down }: Spot) => [across, down])(spots),
    corners: surfaceGridCorners(stacks, slices),
  });
};
