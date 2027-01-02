import { Option } from "effect";

import { box3Center, box3IntersectsBox, rayAt } from "#/math/bounds.ts";
import type { Ray, Triangle } from "#/math/bounds.ts";
import { box3IntersectsSphere, rayIntersectBox, rayIntersectTriangle } from "#/math/extra.ts";
import { capsuleCenter, capsuleIntersectsBox, capsuleTranslate } from "#/math/solids/index.ts";
import type { Capsule } from "#/math/solids/index.ts";
import { vec3Add, vec3Length, vec3Normalize, vec3Scale, vec3Sub } from "#/math/vec3.ts";
import type { Box3, Sphere, Vec3 } from "#/types.ts";

import { collectTriangles, growBranches, octreeBox } from "./octree-branch.ts";
import type { OctreeBranch, OctreeLimits } from "./octree-branch.ts";
import { boxContact, capsuleContact, sphereContact } from "./triangle-contact.ts";
import type { Contact } from "./triangle-contact.ts";

/** @hime5 effect-three.math.octree.ray-hit */
interface OctreeRayHit {
  readonly distance: number;
  readonly triangle: Triangle;
  readonly position: Vec3;
}

/** @hime5 effect-three.math.octree.octree */
export interface Octree {
  readonly box: Box3;
  readonly branches: readonly OctreeBranch[];
  readonly rayTriangles: (ray: Ray) => readonly Triangle[];
  readonly sphereTriangles: (sphere: Sphere) => readonly Triangle[];
  readonly boxTriangles: (box: Box3) => readonly Triangle[];
  readonly capsuleTriangles: (capsule: Capsule) => readonly Triangle[];
  readonly intersectRay: (ray: Ray) => Option.Option<OctreeRayHit>;
  readonly intersectSphere: (sphere: Sphere) => Option.Option<Contact>;
  readonly intersectBox: (box: Box3) => Option.Option<Contact>;
  readonly intersectCapsule: (capsule: Capsule) => Option.Option<Contact>;
}

/** @hime5 effect-three.math.octree.default-limits */
const DEFAULT_LIMITS: OctreeLimits = { trianglesPerLeaf: 8, maxLevel: 16 };

interface Pusher<Shape> {
  readonly touch: (shape: Shape, triangle: Triangle) => Option.Option<Contact>;
  readonly move: (shape: Shape, offset: Vec3) => Shape;
  readonly center: (shape: Shape) => Vec3;
}

/** @hime5 effect-three.math.octree.sphere-pusher */
const SPHERE_PUSHER: Pusher<Sphere> = {
  touch: sphereContact,
  move: ({ center, radius }, offset) => ({ center: vec3Add(center, offset), radius }),
  center: ({ center }) => center,
};

/** @hime5 effect-three.math.octree.box-pusher */
const BOX_PUSHER: Pusher<Box3> = {
  touch: boxContact,
  move: ({ max, min }, offset) => ({ min: vec3Add(min, offset), max: vec3Add(max, offset) }),
  center: box3Center,
};

/** @hime5 effect-three.math.octree.capsule-pusher */
const CAPSULE_PUSHER: Pusher<Capsule> = {
  touch: capsuleContact,
  move: capsuleTranslate,
  center: capsuleCenter,
};

const pushOnce =
  <Shape>({ move, touch }: Pusher<Shape>) =>
  (moved: Option.Option<Shape>, place: Shape, triangle: Triangle): Option.Option<Shape> =>
    touch(place, triangle).pipe(
      Option.map(({ depth, normal }) => move(place, vec3Scale(normal, depth))),
      Option.orElse(() => moved),
    );

const pushOut = <Shape>(
  pusher: Pusher<Shape>,
  trianglesOf: (shape: Shape) => readonly Triangle[],
): ((shape: Shape) => Option.Option<Contact>) => {
  const push = pushOnce(pusher);
  return (shape) => {
    let moved = Option.none<Shape>();
    const keep = (): Shape => shape;
    for (const triangle of trianglesOf(shape)) {
      moved = push(moved, Option.getOrElse(moved, keep), triangle);
    }
    return moved.pipe(
      Option.map((place) => {
        const path = vec3Sub(pusher.center(place), pusher.center(shape));
        return { normal: vec3Normalize(path), depth: vec3Length(path) };
      }),
    );
  };
};

const hitTriangle = (ray: Ray, triangle: Triangle): Option.Option<OctreeRayHit> =>
  rayIntersectTriangle(ray, triangle, true).pipe(
    Option.map((reach) => {
      const position = rayAt(ray, reach);
      return { distance: vec3Length(vec3Sub(position, ray.origin)), triangle, position };
    }),
  );

const reachOf = Option.match({
  onNone: () => Number.POSITIVE_INFINITY,
  onSome: ({ distance }: OctreeRayHit) => distance,
});

const nearestHit = (ray: Ray, triangles: readonly Triangle[]): Option.Option<OctreeRayHit> => {
  let nearest = Option.none<OctreeRayHit>();
  for (const triangle of triangles) {
    const hit = hitTriangle(ray, triangle);
    if (reachOf(hit) < reachOf(nearest)) {
      nearest = hit;
    }
  }
  return nearest;
};

export const createOctree = (
  triangles: readonly Triangle[],
  limits: Partial<OctreeLimits> = DEFAULT_LIMITS,
): Octree => {
  const box = octreeBox(triangles);
  const branches = growBranches({ box, triangles, level: 0 }, { ...DEFAULT_LIMITS, ...limits });
  const touched = (isTouched: (area: Box3) => boolean): readonly Triangle[] => [
    ...new Set(collectTriangles(branches, isTouched)),
  ];
  const rayTriangles: Octree["rayTriangles"] = (ray) =>
    touched((area) => Option.isSome(rayIntersectBox(ray, area)));
  const sphereTriangles: Octree["sphereTriangles"] = (sphere) =>
    touched((area) => box3IntersectsSphere(area, sphere));
  const boxTriangles: Octree["boxTriangles"] = (target) =>
    touched((area) => box3IntersectsBox(target, area));
  const capsuleTriangles: Octree["capsuleTriangles"] = (capsule) =>
    touched((area) => capsuleIntersectsBox(capsule, area));
  return {
    box,
    branches,
    rayTriangles,
    sphereTriangles,
    boxTriangles,
    capsuleTriangles,
    intersectRay: (ray) => nearestHit(ray, rayTriangles(ray)),
    intersectSphere: pushOut(SPHERE_PUSHER, sphereTriangles),
    intersectBox: pushOut(BOX_PUSHER, boxTriangles),
    intersectCapsule: pushOut(CAPSULE_PUSHER, capsuleTriangles),
  };
};
