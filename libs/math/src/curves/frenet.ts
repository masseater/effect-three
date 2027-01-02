import { LAST_OFFSET, NOTHING, WHOLE, X_OFFSET } from "@effect-three/numbers";
import { Array as EffArray, Number as EffNumber } from "effect";

import {
  vec3,
  vec3Add,
  vec3Cross,
  vec3Dot,
  vec3Length,
  vec3Normalize,
  vec3Scale,
} from "#/math/index.ts";
import type { Vec3 } from "#/types.ts";

/** @hime5 effect-three.curves.frenet.frames */
interface FrenetFrames {
  readonly tangents: readonly Vec3[];
  readonly normals: readonly Vec3[];
  readonly binormals: readonly Vec3[];
}

const flattestAxis = (tangent: Vec3): Vec3 => {
  const along = { x: Math.abs(tangent.x), y: Math.abs(tangent.y), zz: Math.abs(tangent.zz) };
  if (along.zz <= along.x && along.zz <= along.y) {
    return vec3(NOTHING, NOTHING, WHOLE);
  }
  if (along.y <= along.x) {
    return vec3(NOTHING, WHOLE, NOTHING);
  }
  return vec3(WHOLE, NOTHING, NOTHING);
};

const startingNormal = (tangent: Vec3): Vec3 => {
  const side = vec3Cross(tangent, flattestAxis(tangent));
  return vec3Cross(tangent, vec3Normalize(side));
};

const turnAround = (value: Vec3, axis: Vec3, angle: number): Vec3 => {
  const cosine = Math.cos(angle);
  const along = vec3Scale(axis, vec3Dot(axis, value) * (WHOLE - cosine));
  const across = vec3Scale(vec3Cross(axis, value), Math.sin(angle));
  return vec3Add(vec3Add(vec3Scale(value, cosine), across), along);
};

const angleBetween = (first: Vec3, second: Vec3): number =>
  Math.acos(EffNumber.clamp(vec3Dot(first, second), { minimum: -1, maximum: 1 }));

const carryNormal = (normal: Vec3, from: Vec3, to: Vec3): Vec3 => {
  const axis = vec3Cross(from, to);
  if (vec3Length(axis) <= Number.EPSILON) {
    return normal;
  }
  return turnAround(normal, vec3Normalize(axis), angleBetween(from, to));
};

const carryNormals = (tangents: readonly Vec3[]): readonly Vec3[] => {
  const [first = vec3()] = tangents;
  const normals: Vec3[] = [];
  let previous = first;
  let normal = startingNormal(first);
  for (const tangent of tangents) {
    normal = carryNormal(normal, previous, tangent);
    normals.push(normal);
    previous = tangent;
  }
  return normals;
};

const closingTwist = (tangents: readonly Vec3[], normals: readonly Vec3[]): number => {
  const first = normals[X_OFFSET] ?? vec3();
  const last = normals[normals.length - LAST_OFFSET] ?? first;
  const step = angleBetween(first, last) / Math.max(WHOLE, normals.length - LAST_OFFSET);
  if (vec3Dot(tangents[X_OFFSET] ?? vec3(), vec3Cross(first, last)) > NOTHING) {
    return -step;
  }
  return step;
};

const closeNormals = (tangents: readonly Vec3[], normals: readonly Vec3[]): readonly Vec3[] => {
  const twist = closingTwist(tangents, normals);
  return EffArray.map((normal: Vec3, index) =>
    turnAround(normal, tangents[index] ?? vec3(), twist * index),
  )(normals);
};

export const curveFrenetFrames = (tangents: readonly Vec3[], closed = false): FrenetFrames => {
  let normals = carryNormals(tangents);
  if (closed) {
    normals = closeNormals(tangents, normals);
  }
  return { tangents, normals, binormals: EffArray.zipWith(tangents, normals, vec3Cross) };
};
