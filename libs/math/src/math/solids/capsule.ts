import { MIDPOINT, NOTHING, WHOLE } from "@effect-three/numbers";

import { vec3, vec3Add, vec3Scale } from "#/math/vec3.ts";
import type { Box3, Vec3 } from "#/types.ts";

/** @hime5 effect-three.math.capsule.capsule */
export interface Capsule {
  readonly start: Vec3;
  readonly end: Vec3;
  readonly radius: number;
}

/** @hime5 effect-three.math.capsule.axis-read */
type AxisRead = (point: Vec3) => number;

const overlapsAlong = (value: Capsule, box: Box3, read: AxisRead): boolean => {
  const low = Math.min(read(value.start), read(value.end));
  const high = Math.max(read(value.start), read(value.end));
  return read(box.min) - high < value.radius && low - read(box.max) < value.radius;
};

export const capsule = (
  start = vec3(),
  end = vec3(NOTHING, WHOLE, NOTHING),
  radius = WHOLE,
): Capsule => ({ start, end, radius });

export const capsuleCenter = (value: Capsule): Vec3 =>
  vec3Scale(vec3Add(value.end, value.start), MIDPOINT);

export const capsuleTranslate = (value: Capsule, offset: Vec3): Capsule => ({
  start: vec3Add(value.start, offset),
  end: vec3Add(value.end, offset),
  radius: value.radius,
});

export const capsuleIntersectsBox = (value: Capsule, box: Box3): boolean =>
  overlapsAlong(value, box, ({ x }) => x) &&
  overlapsAlong(value, box, ({ y }) => y) &&
  overlapsAlong(value, box, ({ zz }) => zz);
