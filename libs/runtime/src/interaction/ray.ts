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
import {
  COLUMN_Y_ROW_X,
  LAST_OFFSET,
  MIDPOINT,
  NOTHING,
  TWICE,
  VEC3_SIZE,
  VEC4_SIZE,
  WHOLE,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Number as EffNumber, Option } from "effect";

import type { RayDescriptor, Vec3 } from "#/types.ts";

import type { Box3, Plane, Sphere } from "./contract.ts";

export const createRay = (origin: Vec3, direction: Vec3): RayDescriptor => ({
  origin,
  direction: vec3Normalize(direction),
});

export const rayAt = (ray: RayDescriptor, distance: number): Vec3 =>
  vec3Add(ray.origin, vec3Scale(ray.direction, distance));

export const rayDistanceToPoint = (ray: RayDescriptor, point: Vec3): number => {
  const offset = vec3Sub(point, ray.origin);
  const proj = vec3Dot(offset, ray.direction);
  if (proj < NOTHING) {
    return vec3Length(offset);
  }
  return vec3Length(vec3Sub(rayAt(ray, proj), point));
};

const pickNonNegativeRoot = (t0: number, t1: number): Option.Option<number> => {
  if (t0 >= NOTHING) {
    return Option.some(t0);
  }
  if (t1 >= NOTHING) {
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
    if (EffNumber.between(origin, { minimum: bounds[X_OFFSET], maximum: bounds[Y_OFFSET] })) {
      return [-Infinity, Infinity];
    }
    return [Infinity, -Infinity];
  }
  const inv = WHOLE / dir;
  const ta = (bounds[X_OFFSET] - origin) * inv;
  const tb = (bounds[Y_OFFSET] - origin) * inv;
  return [Math.min(ta, tb), Math.max(ta, tb)];
};

export const rayIntersectBox3 = (ray: RayDescriptor, box: Box3): Option.Option<number> => {
  const sx = axisSlab(ray.origin.x, ray.direction.x, [box.min.x, box.max.x]);
  const sy = axisSlab(ray.origin.y, ray.direction.y, [box.min.y, box.max.y]);
  const sz = axisSlab(ray.origin.zz, ray.direction.zz, [box.min.zz, box.max.zz]);
  const tMin = Math.max(sx[X_OFFSET], sy[X_OFFSET], sz[X_OFFSET]);
  const tMax = Math.min(sx[Y_OFFSET], sy[Y_OFFSET], sz[Y_OFFSET]);
  if (tMax < NOTHING || tMin > tMax) {
    return Option.none();
  }
  if (tMin >= NOTHING) {
    return Option.some(tMin);
  }
  return Option.some(tMax);
};

export const rayIntersectPlane = (ray: RayDescriptor, plane: Plane): Option.Option<number> => {
  const denom = vec3Dot(plane.normal, ray.direction);
  if (Math.abs(denom) <= Number.EPSILON) {
    if (Math.abs(vec3Dot(ray.origin, plane.normal) + plane.constant) <= Number.EPSILON) {
      return Option.some(NOTHING);
    }
    return Option.none();
  }
  const dist = -(vec3Dot(ray.origin, plane.normal) + plane.constant) / denom;
  if (dist < NOTHING) {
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
  if (rawDot > NOTHING) {
    if (backfaceCulling) {
      return Option.none();
    }
    return Option.some({ sign: 1, denom: rawDot });
  }
  if (rawDot < NOTHING) {
    return Option.some({ sign: -WHOLE, denom: -rawDot });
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
  if (baryU < NOTHING || baryV < NOTHING || baryU + baryV > orient.denom || qd < NOTHING) {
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
  const edge1 = vec3Sub(tri[Y_OFFSET], tri[X_OFFSET]);
  const edge2 = vec3Sub(tri[Z_OFFSET], tri[X_OFFSET]);
  const normal = vec3Cross(edge1, edge2);
  const oriented = orientNormalDot(vec3Dot(ray.direction, normal), backfaceCulling);
  if (Option.isNone(oriented)) {
    return Option.none();
  }
  return hitFromOrientedTriangle(
    ray,
    { origin: tri[X_OFFSET], edge1, edge2, normal },
    oriented.value,
  );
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
  x: ((clientX - rect.left) / Math.max(Number.EPSILON, rect.width)) * TWICE - LAST_OFFSET,
  y: -(((clientY - rect.top) / Math.max(Number.EPSILON, rect.height)) * TWICE - LAST_OFFSET),
});

const unprojectRow = (
  mat: readonly number[],
  row: number,
  clip: readonly [number, number, number],
): number => {
  const c0 = mat[row] ?? NOTHING;
  const c1 = mat[COLUMN_Y_ROW_X + row] ?? NOTHING;
  const c2 = mat[TWICE * VEC4_SIZE + row] ?? NOTHING;
  const c3 = mat[VEC3_SIZE * VEC4_SIZE + row] ?? NOTHING;
  return c0 * clip[X_OFFSET] + c1 * clip[Y_OFFSET] + c2 * clip[Z_OFFSET] + c3;
};

const unprojectNdc = (
  clip: readonly [number, number, number],
  invViewProj: readonly number[],
): Vec3 => {
  const rawW = unprojectRow(invViewProj, W_OFFSET, clip);
  let invW = 1;
  if (Math.abs(rawW) > Number.EPSILON) {
    invW = WHOLE / rawW;
  }
  return vec3(
    unprojectRow(invViewProj, X_OFFSET, clip) * invW,
    unprojectRow(invViewProj, Y_OFFSET, clip) * invW,
    unprojectRow(invViewProj, Z_OFFSET, clip) * invW,
  );
};

export const rayFromCamera = (
  origin: Vec3,
  ndc: Readonly<{ x: number; y: number }>,
  invViewProj: readonly number[],
): RayDescriptor => {
  const worldPt = unprojectNdc([ndc.x, ndc.y, MIDPOINT], invViewProj);
  return createRay(origin, vec3Sub(worldPt, origin));
};

export const rayFromOrthographicCamera = (
  ndc: Readonly<{ x: number; y: number }>,
  invViewProj: readonly number[],
): RayDescriptor => {
  const nearPt = unprojectNdc([ndc.x, ndc.y, -WHOLE], invViewProj);
  const farPt = unprojectNdc([ndc.x, ndc.y, WHOLE], invViewProj);
  return createRay(nearPt, vec3Sub(farPt, nearPt));
};
