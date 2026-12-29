import { FOUR, HALF, ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import {
  vec3,
  vec3Add,
  vec3Cross,
  vec3Dot,
  vec3Length,
  vec3Normalize,
  vec3Scale,
  vec3Sub,
} from "@effect-three/math/math";
import { Number as EffNumber, Option } from "effect";

import type { Box3, Plane, RayDescriptor, Sphere, Vec3 } from "#/types.ts";

export const createRay = (origin: Vec3, direction: Vec3): RayDescriptor => ({
  origin,
  direction: vec3Normalize(direction),
});

export const rayAt = (ray: RayDescriptor, distance: number): Vec3 =>
  vec3Add(ray.origin, vec3Scale(ray.direction, distance));

export const rayDistanceToPoint = (ray: RayDescriptor, point: Vec3): number => {
  const offset = vec3Sub(point, ray.origin);
  const proj = vec3Dot(offset, ray.direction);
  if (proj < ZERO) {
    return vec3Length(offset);
  }
  return vec3Length(vec3Sub(rayAt(ray, proj), point));
};

const pickNonNegativeRoot = (t0: number, t1: number): Option.Option<number> => {
  if (t0 >= ZERO) {
    return Option.some(t0);
  }
  if (t1 >= ZERO) {
    return Option.some(t1);
  }
  return Option.none();
};

export const rayIntersectSphere = (ray: RayDescriptor, sphere: Sphere): Option.Option<number> => {
  const toCenter = vec3Sub(sphere.center, ray.origin);
  const tca = vec3Dot(toCenter, ray.direction);
  const distSq = vec3Dot(toCenter, toCenter) - tca * tca;
  const radSq = sphere.radius * sphere.radius;
  if (distSq > radSq) {
    return Option.none();
  }
  const thc = Math.sqrt(radSq - distSq);
  return pickNonNegativeRoot(tca - thc, tca + thc);
};

const axisSlab = (
  origin: number,
  dir: number,
  bounds: readonly [number, number],
): readonly [number, number] => {
  if (Math.abs(dir) <= Number.EPSILON) {
    if (EffNumber.between(origin, { minimum: bounds[ZERO], maximum: bounds[ONE] })) {
      return [-Infinity, Infinity];
    }
    return [Infinity, -Infinity];
  }
  const inv = ONE / dir;
  const ta = (bounds[ZERO] - origin) * inv;
  const tb = (bounds[ONE] - origin) * inv;
  return [Math.min(ta, tb), Math.max(ta, tb)];
};

export const rayIntersectBox3 = (ray: RayDescriptor, box: Box3): Option.Option<number> => {
  const sx = axisSlab(ray.origin.x, ray.direction.x, [box.min.x, box.max.x]);
  const sy = axisSlab(ray.origin.y, ray.direction.y, [box.min.y, box.max.y]);
  const sz = axisSlab(ray.origin.zz, ray.direction.zz, [box.min.zz, box.max.zz]);
  const tMin = Math.max(sx[ZERO], sy[ZERO], sz[ZERO]);
  const tMax = Math.min(sx[ONE], sy[ONE], sz[ONE]);
  if (tMax < ZERO || tMin > tMax) {
    return Option.none();
  }
  if (tMin >= ZERO) {
    return Option.some(tMin);
  }
  return Option.some(tMax);
};

export const rayIntersectPlane = (ray: RayDescriptor, plane: Plane): Option.Option<number> => {
  const denom = vec3Dot(plane.normal, ray.direction);
  if (Math.abs(denom) <= Number.EPSILON) {
    if (Math.abs(vec3Dot(ray.origin, plane.normal) + plane.constant) <= Number.EPSILON) {
      return Option.some(ZERO);
    }
    return Option.none();
  }
  const dist = -(vec3Dot(ray.origin, plane.normal) + plane.constant) / denom;
  if (dist < ZERO) {
    return Option.none();
  }
  return Option.some(dist);
};

/** @hime5 effect-three.runtime.interaction.triangle-verts */
export type TriangleVerts = readonly [Vec3, Vec3, Vec3];

const orientNormalDot = (
  rawDot: number,
  backfaceCulling: boolean,
): Option.Option<Readonly<{ sign: number; denom: number }>> => {
  if (rawDot > ZERO) {
    if (backfaceCulling) {
      return Option.none();
    }
    return Option.some({ sign: ONE, denom: rawDot });
  }
  if (rawDot < ZERO) {
    return Option.some({ sign: -ONE, denom: -rawDot });
  }
  return Option.none();
};

const hitFromOrientedTriangle = (
  ray: RayDescriptor,
  basis: Readonly<{ origin: Vec3; edge1: Vec3; edge2: Vec3; normal: Vec3 }>,
  orient: Readonly<{ sign: number; denom: number }>,
): Option.Option<Readonly<{ distance: number; point: Vec3; normal: Vec3 }>> => {
  const diff = vec3Sub(ray.origin, basis.origin);
  const baryU = orient.sign * vec3Dot(ray.direction, vec3Cross(diff, basis.edge2));
  const baryV = orient.sign * vec3Dot(ray.direction, vec3Cross(basis.edge1, diff));
  const qd = -orient.sign * vec3Dot(diff, basis.normal);
  if (baryU < ZERO || baryV < ZERO || baryU + baryV > orient.denom || qd < ZERO) {
    return Option.none();
  }
  const dist = qd / orient.denom;
  return Option.some({
    distance: dist,
    point: rayAt(ray, dist),
    normal: vec3Normalize(basis.normal),
  });
};

export const rayIntersectTriangle = (
  ray: RayDescriptor,
  tri: TriangleVerts,
  backfaceCulling = false,
): Option.Option<Readonly<{ distance: number; point: Vec3; normal: Vec3 }>> => {
  const edge1 = vec3Sub(tri[ONE], tri[ZERO]);
  const edge2 = vec3Sub(tri[TWO], tri[ZERO]);
  const normal = vec3Cross(edge1, edge2);
  const oriented = orientNormalDot(vec3Dot(ray.direction, normal), backfaceCulling);
  if (Option.isNone(oriented)) {
    return Option.none();
  }
  return hitFromOrientedTriangle(ray, { origin: tri[ZERO], edge1, edge2, normal }, oriented.value);
};

/** @hime5 effect-three.runtime.interaction.rect-bounds */
export interface ViewportRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export const ndcFromPointer = (
  clientX: number,
  clientY: number,
  rect: ViewportRect,
): Readonly<{ x: number; y: number }> => ({
  x: ((clientX - rect.left) / Math.max(Number.EPSILON, rect.width)) * TWO - ONE,
  y: -(((clientY - rect.top) / Math.max(Number.EPSILON, rect.height)) * TWO - ONE),
});

const unprojectRow = (
  mat: readonly number[],
  row: number,
  clip: readonly [number, number, number],
): number => {
  const c0 = mat[row] ?? ZERO;
  const c1 = mat[FOUR + row] ?? ZERO;
  const c2 = mat[TWO * FOUR + row] ?? ZERO;
  const c3 = mat[THREE * FOUR + row] ?? ZERO;
  return c0 * clip[ZERO] + c1 * clip[ONE] + c2 * clip[TWO] + c3;
};

const unprojectNdc = (
  clip: readonly [number, number, number],
  invViewProj: readonly number[],
): Vec3 => {
  const rawW = unprojectRow(invViewProj, THREE, clip);
  let invW = ONE;
  if (Math.abs(rawW) > Number.EPSILON) {
    invW = ONE / rawW;
  }
  return vec3(
    unprojectRow(invViewProj, ZERO, clip) * invW,
    unprojectRow(invViewProj, ONE, clip) * invW,
    unprojectRow(invViewProj, TWO, clip) * invW,
  );
};

export const rayFromCamera = (
  origin: Vec3,
  ndc: Readonly<{ x: number; y: number }>,
  invViewProj: readonly number[],
): RayDescriptor => {
  const worldPt = unprojectNdc([ndc.x, ndc.y, HALF], invViewProj);
  return createRay(origin, vec3Sub(worldPt, origin));
};

export const rayFromOrthographicCamera = (
  ndc: Readonly<{ x: number; y: number }>,
  invViewProj: readonly number[],
): RayDescriptor => {
  const nearPt = unprojectNdc([ndc.x, ndc.y, -ONE], invViewProj);
  const farPt = unprojectNdc([ndc.x, ndc.y, ONE], invViewProj);
  return createRay(nearPt, vec3Sub(farPt, nearPt));
};
