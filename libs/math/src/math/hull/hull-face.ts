import { TRIANGLE_CORNERS, WHOLE } from "@effect-three/numbers";

import { triangleArea, triangleNormal } from "#/math/bounds.ts";
import { vec3Add, vec3Distance, vec3DistanceSq, vec3Dot, vec3Scale } from "#/math/vec3.ts";
import type { Vec3 } from "#/types.ts";

/** @hime5 effect-three.math.hull-face.hull-face */
export interface HullFace {
  readonly corners: readonly [Vec3, Vec3, Vec3];
  readonly normal: Vec3;
  readonly midpoint: Vec3;
  readonly constant: number;
  readonly area: number;
}

/** @hime5 effect-three.math.hull-face.hull-edge */
export interface HullEdge {
  readonly tail: Vec3;
  readonly head: Vec3;
  readonly length: number;
  readonly lengthSquared: number;
}

export const convexHullFace = (first: Vec3, second: Vec3, third: Vec3): HullFace => {
  const corners = { first, second, third };
  const normal = triangleNormal(corners);
  const sum = vec3Add(vec3Add(first, second), third);
  const midpoint = vec3Scale(sum, WHOLE / TRIANGLE_CORNERS);
  return {
    corners: [first, second, third],
    normal,
    midpoint,
    constant: vec3Dot(normal, midpoint),
    area: triangleArea(corners),
  };
};

export const faceDistance = ({ constant, normal }: HullFace, point: Vec3): number =>
  vec3Dot(normal, point) - constant;

const edgeBetween = (tail: Vec3, head: Vec3): HullEdge => ({
  tail,
  head,
  length: vec3Distance(tail, head),
  lengthSquared: vec3DistanceSq(tail, head),
});

export const convexHullEdges = ({
  corners: [first, second, third],
}: HullFace): readonly HullEdge[] => [
  edgeBetween(third, first),
  edgeBetween(first, second),
  edgeBetween(second, third),
];
