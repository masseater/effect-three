import type { convexHullFace } from "@effect-three/math/math";
import { createConvexHull, vec3ToArray } from "@effect-three/math/math";
import { Array as EffArray } from "effect";

import type { BufferGeometry, Vec3 } from "#/types.ts";

import { assembleSurface } from "./assemble.ts";

export const convexGeometry = (points: readonly Vec3[]): BufferGeometry => {
  const { faces } = createConvexHull(points);
  const places = EffArray.flatMap(({ corners }: ReturnType<typeof convexHullFace>) =>
    EffArray.flatMap(vec3ToArray)(corners),
  )(faces);
  const normals = EffArray.flatMap(({ corners, normal }: ReturnType<typeof convexHullFace>) =>
    EffArray.flatMap(() => vec3ToArray(normal))(corners),
  )(faces);
  return assembleSurface({ places, normals });
};
