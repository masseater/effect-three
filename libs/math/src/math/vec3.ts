import { NOTHING, TWICE, WHOLE, Y_OFFSET, Z_OFFSET } from "@effect-three/numbers";

import type { Vec3 } from "#/types.ts";

export const vec3 = (x = NOTHING, y = NOTHING, zz = NOTHING): Vec3 => ({ x, y, zz });

export const vec3Add = (first: Vec3, second: Vec3): Vec3 => ({
  x: first.x + second.x,
  y: first.y + second.y,
  zz: first.zz + second.zz,
});

export const vec3Sub = (first: Vec3, second: Vec3): Vec3 => ({
  x: first.x - second.x,
  y: first.y - second.y,
  zz: first.zz - second.zz,
});

export const vec3Mul = (first: Vec3, second: Vec3): Vec3 => ({
  x: first.x * second.x,
  y: first.y * second.y,
  zz: first.zz * second.zz,
});

export const vec3Scale = (value: Vec3, scalar: number): Vec3 => ({
  x: value.x * scalar,
  y: value.y * scalar,
  zz: value.zz * scalar,
});

export const vec3Dot = (first: Vec3, second: Vec3): number =>
  first.x * second.x + first.y * second.y + first.zz * second.zz;

export const vec3Cross = (first: Vec3, second: Vec3): Vec3 => ({
  x: first.y * second.zz - first.zz * second.y,
  y: first.zz * second.x - first.x * second.zz,
  zz: first.x * second.y - first.y * second.x,
});

export const vec3LengthSq = (value: Vec3): number =>
  value.x * value.x + value.y * value.y + value.zz * value.zz;

export const vec3Length = (value: Vec3): number => Math.sqrt(vec3LengthSq(value));

export const vec3DistanceSq = (first: Vec3, second: Vec3): number =>
  vec3LengthSq(vec3Sub(first, second));

export const vec3Distance = (first: Vec3, second: Vec3): number =>
  Math.sqrt(vec3DistanceSq(first, second));

export const vec3ManhattanLength = (value: Vec3): number =>
  Math.abs(value.x) + Math.abs(value.y) + Math.abs(value.zz);

export const vec3Normalize = (value: Vec3): Vec3 => {
  const len = vec3Length(value);
  if (len === NOTHING) {
    return vec3();
  }
  return vec3Scale(value, WHOLE / len);
};

export const vec3Lerp = (first: Vec3, second: Vec3, alpha: number): Vec3 => ({
  x: first.x + (second.x - first.x) * alpha,
  y: first.y + (second.y - first.y) * alpha,
  zz: first.zz + (second.zz - first.zz) * alpha,
});

export const vec3Reflect = (incident: Vec3, normal: Vec3): Vec3 =>
  vec3Sub(incident, vec3Scale(normal, TWICE * vec3Dot(incident, normal)));

export const vec3ProjectOnVector = (value: Vec3, target: Vec3): Vec3 => {
  const denominator = vec3LengthSq(target);
  if (denominator === NOTHING) {
    return vec3();
  }
  return vec3Scale(target, vec3Dot(target, value) / denominator);
};

export const vec3ProjectOnPlane = (value: Vec3, planeNormal: Vec3): Vec3 =>
  vec3Sub(value, vec3ProjectOnVector(value, planeNormal));

export const vec3AngleTo = (first: Vec3, second: Vec3): number => {
  const denominator = Math.sqrt(vec3LengthSq(first) * vec3LengthSq(second));
  if (denominator === NOTHING) {
    return Math.PI * (WHOLE / TWICE);
  }
  const cosine = vec3Dot(first, second) / denominator;
  if (cosine <= -WHOLE) {
    return Math.PI;
  }
  if (cosine >= WHOLE) {
    return NOTHING;
  }
  return Math.acos(cosine);
};

export const vec3Negate = (value: Vec3): Vec3 => ({
  x: -value.x,
  y: -value.y,
  zz: -value.zz,
});

export const vec3Min = (first: Vec3, second: Vec3): Vec3 => ({
  x: Math.min(first.x, second.x),
  y: Math.min(first.y, second.y),
  zz: Math.min(first.zz, second.zz),
});

export const vec3Max = (first: Vec3, second: Vec3): Vec3 => ({
  x: Math.max(first.x, second.x),
  y: Math.max(first.y, second.y),
  zz: Math.max(first.zz, second.zz),
});

export const vec3Equals = (first: Vec3, second: Vec3): boolean =>
  first.x === second.x && first.y === second.y && first.zz === second.zz;

export const vec3ToArray = (value: Vec3): readonly [number, number, number] => [
  value.x,
  value.y,
  value.zz,
];

export const vec3FromArray = (source: readonly number[], offset = NOTHING): Vec3 => ({
  x: source[offset] ?? NOTHING,
  y: source[offset + Y_OFFSET] ?? NOTHING,
  zz: source[offset + Z_OFFSET] ?? NOTHING,
});
