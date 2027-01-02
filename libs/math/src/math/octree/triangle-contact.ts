import { NOTHING, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Option } from "effect";

import { line3ClosestPointToPoint, planeDistanceToPoint, triangleNormal } from "#/math/bounds.ts";
import type { Line3, Triangle } from "#/math/bounds.ts";
import { triangleBarycoord } from "#/math/extra.ts";
import type { Capsule } from "#/math/solids/index.ts";
import {
  vec3,
  vec3Add,
  vec3Dot,
  vec3Length,
  vec3Lerp,
  vec3Normalize,
  vec3Scale,
  vec3Sub,
} from "#/math/vec3.ts";
import type { Box3, Plane, Sphere, Vec3 } from "#/types.ts";

import { closestBetweenSegments } from "./segment-gap.ts";
import { box3IntersectsTriangle } from "./triangle-box.ts";

/** @hime5 effect-three.math.octree.contact */
export interface Contact {
  readonly normal: Vec3;
  readonly depth: number;
}

const planeOf = (triangle: Triangle): Plane => {
  const normal = triangleNormal(triangle);
  return { normal, constant: -vec3Dot(triangle.first, normal) };
};

const edgesOf = ({ first, second, third }: Triangle): readonly Line3[] => [
  { start: first, end: second },
  { start: second, end: third },
  { start: third, end: first },
];

const covers = (triangle: Triangle, point: Vec3): boolean =>
  triangleBarycoord(point, triangle).pipe(
    Option.exists(({ x, y }) => x >= NOTHING && y >= NOTHING && x + y <= WHOLE),
  );

const contactBetween = (from: Vec3, near: Vec3, radius: number): Option.Option<Contact> => {
  const gap = vec3Sub(from, near);
  if (vec3Dot(gap, gap) < radius * radius) {
    return Option.some({ normal: vec3Normalize(gap), depth: radius - vec3Length(gap) });
  }
  return Option.none();
};

const missesPlane = (near: number, far: number, radius: number): boolean =>
  (near > NOTHING && far > NOTHING) || (near < -radius && far < -radius);

export const capsuleContact = (
  { end, radius, start }: Capsule,
  triangle: Triangle,
): Option.Option<Contact> => {
  const plane = planeOf(triangle);
  const near = planeDistanceToPoint(plane, start) - radius;
  const far = planeDistanceToPoint(plane, end) - radius;
  if (missesPlane(near, far, radius)) {
    return Option.none();
  }
  const ratio = Math.abs(near / (Math.abs(near) + Math.abs(far)));
  if (covers(triangle, vec3Lerp(start, end, ratio))) {
    return Option.some({ normal: plane.normal, depth: Math.abs(Math.min(near, far)) });
  }
  return Option.firstSomeOf(
    EffArray.map((edge: Line3) => {
      const gap = closestBetweenSegments({ start, end }, edge);
      return contactBetween(gap.own, gap.other, radius);
    })(edgesOf(triangle)),
  );
};

const facingSide = (slope: number, low: number, high: number): number => {
  if (slope > NOTHING) {
    return low;
  }
  return high;
};

export const boxContact = (box: Box3, triangle: Triangle): Option.Option<Contact> => {
  if (!box3IntersectsTriangle(box, triangle)) {
    return Option.none();
  }
  const plane = planeOf(triangle);
  const corner = vec3(
    facingSide(plane.normal.x, box.min.x, box.max.x),
    facingSide(plane.normal.y, box.min.y, box.max.y),
    facingSide(plane.normal.zz, box.min.zz, box.max.zz),
  );
  return Option.some({ normal: plane.normal, depth: -planeDistanceToPoint(plane, corner) });
};

export const sphereContact = (
  { center, radius }: Sphere,
  triangle: Triangle,
): Option.Option<Contact> => {
  const plane = planeOf(triangle);
  const height = planeDistanceToPoint(plane, center);
  if (Math.abs(height) > radius) {
    return Option.none();
  }
  if (covers(triangle, center)) {
    return Option.some({ normal: plane.normal, depth: Math.abs(height - radius) });
  }
  const foot = vec3Add(center, vec3Scale(plane.normal, -height));
  return Option.firstSomeOf(
    EffArray.map((edge: Line3) =>
      contactBetween(center, line3ClosestPointToPoint(edge, foot, true), radius),
    )(edgesOf(triangle)),
  );
};
