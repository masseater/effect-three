import {
  FLIPPED,
  MIDPOINT,
  NOTHING,
  VEC3_SIZE,
  WHOLE,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Number as EffNumber, Option } from "effect";

import type { Box3, Plane, Sphere, Vec2, Vec3 } from "#/types.ts";

import { clamp } from "./utils.ts";
import { vec2, vec2Add, vec2Max, vec2Min, vec2Scale, vec2Sub } from "./vec2.ts";
import {
  vec3,
  vec3Add,
  vec3Cross,
  vec3Dot,
  vec3Length,
  vec3LengthSq,
  vec3Max,
  vec3Min,
  vec3Normalize,
  vec3Scale,
  vec3Sub,
} from "./vec3.ts";

/** @hime5 effect-three.math.bounds.box2 */
export interface Box2 {
  readonly min: Vec2;
  readonly max: Vec2;
}

/** @hime5 effect-three.math.bounds.ray */
export interface Ray {
  readonly origin: Vec3;
  readonly direction: Vec3;
}

/** @hime5 effect-three.math.bounds.line3 */
export interface Line3 {
  readonly start: Vec3;
  readonly end: Vec3;
}

/** @hime5 effect-three.math.bounds.triangle */
export interface Triangle {
  readonly first: Vec3;
  readonly second: Vec3;
  readonly third: Vec3;
}

export const box2Empty = (): Box2 => ({
  min: vec2(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY),
  max: vec2(Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY),
});

export const box2ExpandByPoint = (box: Box2, point: Vec2): Box2 => ({
  min: vec2Min(box.min, point),
  max: vec2Max(box.max, point),
});

export const box2FromPoints = (points: readonly Vec2[]): Box2 => {
  let result = box2Empty();
  for (const point of points) {
    result = box2ExpandByPoint(result, point);
  }
  return result;
};

export const box2IsEmpty = (box: Box2): boolean => box.max.x < box.min.x || box.max.y < box.min.y;

export const box2Center = (box: Box2): Vec2 => {
  if (box2IsEmpty(box)) {
    return vec2();
  }
  return vec2Scale(vec2Add(box.min, box.max), MIDPOINT);
};

export const box2Size = (box: Box2): Vec2 => {
  if (box2IsEmpty(box)) {
    return vec2();
  }
  return vec2Sub(box.max, box.min);
};

export const box2ContainsBox = (outer: Box2, inner: Box2): boolean =>
  outer.min.x <= inner.min.x &&
  inner.max.x <= outer.max.x &&
  outer.min.y <= inner.min.y &&
  inner.max.y <= outer.max.y;

export const box3Empty = (): Box3 => ({
  min: vec3(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY),
  max: vec3(Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY),
});

export const box3ExpandByPoint = (box: Box3, point: Vec3): Box3 => ({
  min: vec3Min(box.min, point),
  max: vec3Max(box.max, point),
});

export const box3FromPoints = (points: readonly Vec3[]): Box3 => {
  let result = box3Empty();
  for (const point of points) {
    result = box3ExpandByPoint(result, point);
  }
  return result;
};

export const box3FromFloatArray = (source: Float32Array | readonly number[]): Box3 => {
  let result = box3Empty();
  for (let idx = 0; idx + Z_OFFSET < source.length; idx += VEC3_SIZE) {
    result = box3ExpandByPoint(
      result,
      vec3(
        source[idx] ?? NOTHING,
        source[idx + Y_OFFSET] ?? NOTHING,
        source[idx + Z_OFFSET] ?? NOTHING,
      ),
    );
  }
  return result;
};

export const box3Center = (box: Box3): Vec3 => vec3Scale(vec3Add(box.min, box.max), MIDPOINT);

export const box3Size = (box: Box3): Vec3 => vec3Sub(box.max, box.min);

export const box3ContainsPoint = (box: Box3, point: Vec3): boolean =>
  EffNumber.between(point.x, { minimum: box.min.x, maximum: box.max.x }) &&
  EffNumber.between(point.y, { minimum: box.min.y, maximum: box.max.y }) &&
  EffNumber.between(point.zz, { minimum: box.min.zz, maximum: box.max.zz });

export const box3IntersectsBox = (first: Box3, second: Box3): boolean =>
  !(
    second.max.x < first.min.x ||
    second.min.x > first.max.x ||
    second.max.y < first.min.y ||
    second.min.y > first.max.y ||
    second.max.zz < first.min.zz ||
    second.min.zz > first.max.zz
  );

export const sphere = (center = vec3(), radius = FLIPPED): Sphere => ({ center, radius });

export const sphereFromBox3 = (box: Box3): Sphere => {
  const center = box3Center(box);
  const radius = vec3Length(box3Size(box)) * MIDPOINT;
  return { center, radius };
};

export const plane = (normal = vec3(WHOLE, NOTHING, NOTHING), constant = NOTHING): Plane => ({
  normal,
  constant,
});

export const planeNormalize = (value: Plane): Plane => {
  const len = vec3Length(value.normal);
  if (len === NOTHING) {
    return value;
  }
  const inv = WHOLE / len;
  return { normal: vec3Scale(value.normal, inv), constant: value.constant * inv };
};

export const planeDistanceToPoint = (value: Plane, point: Vec3): number =>
  vec3Dot(value.normal, point) + value.constant;

export const ray = (origin = vec3(), direction = vec3(NOTHING, NOTHING, FLIPPED)): Ray => ({
  origin,
  direction: vec3Normalize(direction),
});

export const rayAt = (value: Ray, dist: number): Vec3 =>
  vec3Add(value.origin, vec3Scale(value.direction, dist));

const pickRayHit = (t0: number, t1: number): Option.Option<number> => {
  if (t1 < NOTHING) {
    return Option.none();
  }
  if (t0 < NOTHING) {
    return Option.some(t1);
  }
  return Option.some(t0);
};

export const rayIntersectSphere = (value: Ray, target: Sphere): Option.Option<number> => {
  const oc = vec3Sub(target.center, value.origin);
  const tca = vec3Dot(oc, value.direction);
  const distSq = vec3LengthSq(oc) - tca * tca;
  const radiusSq = target.radius * target.radius;
  if (distSq > radiusSq) {
    return Option.none();
  }
  const thc = Math.sqrt(radiusSq - distSq);
  return pickRayHit(tca - thc, tca + thc);
};

export const line3 = (start = vec3(), end = vec3()): Line3 => ({ start, end });

export const line3ClosestPointToPoint = (line: Line3, point: Vec3, clampToLine = false): Vec3 => {
  const startEnd = vec3Sub(line.end, line.start);
  const startEndSq = vec3Dot(startEnd, startEnd);
  if (startEndSq === NOTHING) {
    return line.start;
  }
  const startToPoint = vec3Sub(point, line.start);
  let param = vec3Dot(startEnd, startToPoint) / startEndSq;
  if (clampToLine) {
    param = clamp(param, NOTHING, WHOLE);
  }
  return vec3Add(line.start, vec3Scale(startEnd, param));
};

export const triangleNormal = (tri: Triangle): Vec3 =>
  vec3Normalize(vec3Cross(vec3Sub(tri.third, tri.second), vec3Sub(tri.first, tri.second)));

export const triangleArea = (tri: Triangle): number =>
  vec3Length(vec3Cross(vec3Sub(tri.third, tri.second), vec3Sub(tri.first, tri.second))) * MIDPOINT;
