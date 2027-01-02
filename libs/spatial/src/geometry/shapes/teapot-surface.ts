import { vec3, vec3Cross, vec3Normalize } from "@effect-three/math/math";
import {
  MAT4_SIZE,
  NOTHING,
  VEC3_SIZE,
  VEC4_SIZE,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Array as EffArray } from "effect";

import type { Vec3 } from "#/types.ts";

import { curveOf, powersOf, sampleBezier, slopesOf, solveBezier } from "./bezier-patch.ts";
import type { Curve } from "./bezier-patch.ts";
import { CORNER_PLACES, PATCH_CORNERS } from "./teapot-patches.ts";

/** @hime5 effect-three.geometry.teapot.stretch */
export interface TeapotStretch {
  readonly flat: number;
  readonly upright: number;
}

/** @hime5 effect-three.geometry.teapot.solved-patch */
interface SolvedPatch {
  readonly x: readonly Curve[];
  readonly y: readonly Curve[];
  readonly zz: readonly Curve[];
}

/** @hime5 effect-three.geometry.teapot.surface-spot */
interface SurfaceSpot {
  readonly place: Vec3;
  readonly normal: Vec3;
}

const controlsAlong = (patch: number, axis: number, scale: number): readonly Curve[] => {
  const sides = EffArray.makeBy(VEC4_SIZE, (side) => side);
  const controlAt = (row: number, col: number): number => {
    const corner = PATCH_CORNERS[patch * MAT4_SIZE + row * VEC4_SIZE + col] ?? NOTHING;
    return (CORNER_PLACES[corner * VEC3_SIZE + axis] ?? NOTHING) * scale;
  };
  return EffArray.map((col: number) =>
    curveOf(EffArray.map((row: number) => controlAt(row, col))(sides)),
  )(sides);
};

export const solvePatch = (patch: number, { flat, upright }: TeapotStretch): SolvedPatch => ({
  x: solveBezier(controlsAlong(patch, X_OFFSET, flat)),
  y: solveBezier(controlsAlong(patch, Y_OFFSET, flat)),
  zz: solveBezier(controlsAlong(patch, Z_OFFSET, upright)),
});

const sampleAt = ({ x, y, zz }: SolvedPatch, down: Curve, across: Curve): Vec3 =>
  vec3(
    sampleBezier(x, down, across),
    sampleBezier(y, down, across),
    sampleBezier(zz, down, across),
  );

export const spotOn = (solved: SolvedPatch, down: number, across: number): SurfaceSpot => {
  const downPowers = powersOf(down);
  const acrossPowers = powersOf(across);
  const slopeAcross = sampleAt(solved, downPowers, slopesOf(across));
  const slopeDown = sampleAt(solved, slopesOf(down), acrossPowers);
  return {
    place: sampleAt(solved, downPowers, acrossPowers),
    normal: vec3Normalize(vec3Cross(slopeAcross, slopeDown)),
  };
};
