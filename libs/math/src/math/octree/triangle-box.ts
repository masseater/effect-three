import { NOTHING, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, pipe } from "effect";

import { box3Center } from "#/math/bounds.ts";
import type { Triangle } from "#/math/bounds.ts";
import { vec3, vec3Cross, vec3Dot, vec3Sub } from "#/math/vec3.ts";
import type { Box3, Vec3 } from "#/types.ts";

const edgeAxes = ({ x, y, zz }: Vec3): readonly Vec3[] => [
  vec3(NOTHING, -zz, y),
  vec3(zz, NOTHING, -x),
  vec3(-y, x, NOTHING),
];

const overlapsOn =
  (corners: readonly Vec3[], extents: Vec3) =>
  (axis: Vec3): boolean => {
    const reach =
      extents.x * Math.abs(axis.x) + extents.y * Math.abs(axis.y) + extents.zz * Math.abs(axis.zz);
    const spots = EffArray.map((corner: Vec3) => vec3Dot(corner, axis))(corners);
    const isBelow = pipe(
      spots,
      EffArray.every((spot) => spot < -reach),
    );
    const isAbove = pipe(
      spots,
      EffArray.every((spot) => spot > reach),
    );
    return !isBelow && !isAbove;
  };

const isEmpty = ({ max, min }: Box3): boolean => max.x < min.x || max.y < min.y || max.zz < min.zz;

export const box3IntersectsTriangle = (box: Box3, { first, second, third }: Triangle): boolean => {
  const center = box3Center(box);
  const edges = [vec3Sub(second, first), vec3Sub(third, second), vec3Sub(first, third)];
  const [near = first, next = second] = edges;
  const corners = EffArray.map((corner: Vec3) => vec3Sub(corner, center))([first, second, third]);
  const axes = [
    vec3(WHOLE, NOTHING, NOTHING),
    vec3(NOTHING, WHOLE, NOTHING),
    vec3(NOTHING, NOTHING, WHOLE),
    ...EffArray.flatMap(edgeAxes)(edges),
    vec3Cross(near, next),
  ];
  const overlaps = overlapsOn(corners, vec3Sub(box.max, center));
  return !isEmpty(box) && pipe(axes, EffArray.every(overlaps));
};
