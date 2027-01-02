import { MIDPOINT, NOTHING, STEP, TWICE } from "@effect-three/numbers";
import { Array as EffArray } from "effect";

import { box3Empty, box3ExpandByPoint } from "#/math/bounds.ts";
import type { Triangle } from "#/math/bounds.ts";
import { vec3, vec3Add, vec3Mul, vec3Scale, vec3Sub } from "#/math/vec3.ts";
import type { Box3, Vec3 } from "#/types.ts";

import { box3IntersectsTriangle } from "./triangle-box.ts";

/** @hime5 effect-three.math.octree.box-margin */
const BOX_MARGIN = 0.01;

/** @hime5 effect-three.math.octree.branch */
export interface OctreeBranch {
  readonly box: Box3;
  readonly triangles: readonly Triangle[];
  readonly branches: readonly OctreeBranch[];
}

/** @hime5 effect-three.math.octree.limits */
export interface OctreeLimits {
  readonly trianglesPerLeaf: number;
  readonly maxLevel: number;
}

export const octreeBox = (triangles: readonly Triangle[]): Box3 => {
  let bounds = box3Empty();
  for (const { first, second, third } of triangles) {
    bounds = box3ExpandByPoint(box3ExpandByPoint(box3ExpandByPoint(bounds, first), second), third);
  }
  return { min: vec3Sub(bounds.min, vec3(BOX_MARGIN, BOX_MARGIN, BOX_MARGIN)), max: bounds.max };
};

const octantsOf = (box: Box3): readonly Box3[] => {
  const half = vec3Scale(vec3Sub(box.max, box.min), MIDPOINT);
  const sides = EffArray.makeBy(TWICE, (side) => side);
  const steps = EffArray.flatMap((x: number) =>
    EffArray.flatMap((y: number) => EffArray.map((zz: number) => vec3(x, y, zz))(sides))(sides),
  )(sides);
  return EffArray.map((step: Vec3) => {
    const min = vec3Add(box.min, vec3Mul(step, half));
    return { min, max: vec3Add(min, half) };
  })(steps);
};

/** @hime5 effect-three.math.octree.soil */
interface Soil {
  readonly box: Box3;
  readonly triangles: readonly Triangle[];
  readonly level: number;
}

export const growBranches = (soil: Soil, limits: OctreeLimits): readonly OctreeBranch[] => {
  const falling = EffArray.reverse(soil.triangles);
  const branches: OctreeBranch[] = [];
  for (const box of octantsOf(soil.box)) {
    const isInside = EffArray.filter<Triangle>((triangle) => box3IntersectsTriangle(box, triangle));
    const triangles = isInside(falling);
    if (triangles.length > limits.trianglesPerLeaf && soil.level < limits.maxLevel) {
      branches.push({
        box,
        triangles: [],
        branches: growBranches({ box, triangles, level: soil.level + STEP }, limits),
      });
    } else if (triangles.length > NOTHING) {
      branches.push({ box, triangles, branches: [] });
    }
  }
  return branches;
};

export const collectTriangles = (
  branches: readonly OctreeBranch[],
  isTouched: (box: Box3) => boolean,
): readonly Triangle[] =>
  EffArray.flatMap((branch: OctreeBranch) => {
    if (!isTouched(branch.box)) {
      return [];
    }
    return [branch.triangles, collectTriangles(branch.branches, isTouched)].flat();
  })(branches);
