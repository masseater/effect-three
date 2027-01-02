import { NOTHING } from "@effect-three/numbers";
import { Array as EffArray, Option, pipe } from "effect";

import { rayAt } from "#/math/bounds.ts";
import type { Ray } from "#/math/bounds.ts";
import { vec3Dot } from "#/math/vec3.ts";
import type { Vec3 } from "#/types.ts";

import { firstHull, hullTolerance } from "./first-hull.ts";
import { growHull } from "./grow-hull.ts";
import { faceDistance } from "./hull-face.ts";
import type { HullFace } from "./hull-face.ts";

/** @hime5 effect-three.math.convex-hull.convex-hull */
export interface ConvexHull {
  readonly faces: readonly HullFace[];
  readonly tolerance: number;
  readonly containsPoint: (point: Vec3) => boolean;
  readonly intersectRay: (ray: Ray) => Option.Option<Vec3>;
}

/** @hime5 effect-three.math.convex-hull.crossing */
interface Crossing {
  readonly near: number;
  readonly far: number;
}

const crossFace = ({ far, near }: Crossing, height: number, slope: number): Crossing => {
  const reach = -height / slope;
  if (slope > NOTHING && reach > NOTHING) {
    return { near, far: Math.min(reach, far) };
  }
  if (slope < NOTHING && reach > NOTHING) {
    return { near: Math.max(reach, near), far };
  }
  return { near, far };
};

const enterFaces = (faces: readonly HullFace[], ray: Ray): Option.Option<number> => {
  let crossing: Crossing = { near: Number.NEGATIVE_INFINITY, far: Number.POSITIVE_INFINITY };
  for (const face of faces) {
    const height = faceDistance(face, ray.origin);
    const slope = vec3Dot(face.normal, ray.direction);
    crossing = crossFace(crossing, height, slope);
    if ((height > NOTHING && slope >= NOTHING) || crossing.near > crossing.far) {
      return Option.none();
    }
  }
  return Option.some(crossing).pipe(
    Option.map(({ far, near }) => {
      if (near === Number.NEGATIVE_INFINITY) {
        return far;
      }
      return near;
    }),
  );
};

export const createConvexHull = (points: readonly Vec3[]): ConvexHull => {
  const tolerance = hullTolerance(points);
  const faces = pipe(
    firstHull(points),
    Option.map((first) => growHull(points, tolerance, first)),
    Option.getOrElse((): readonly HullFace[] => []),
  );
  return {
    faces,
    tolerance,
    containsPoint: (point) =>
      pipe(
        faces,
        EffArray.every((face) => faceDistance(face, point) <= tolerance),
      ),
    intersectRay: (ray) =>
      enterFaces(faces, ray).pipe(Option.map((distance) => rayAt(ray, distance))),
  };
};
