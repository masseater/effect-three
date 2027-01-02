import { createMat4, createSphere, vec3 } from "@effect-three/math/math";
import { MIDPOINT, STEP } from "@effect-three/numbers";
import { Option } from "effect";

import type { Mat4Like, MutableBufferGeometry, MutableSphere, Vec2 } from "#/types.ts";

type SphereSource = Readonly<
  Pick<MutableBufferGeometry, "boundingSphere" | "computeBoundingSphere">
>;

type Ball = Readonly<Pick<MutableSphere, "clone">>;

export const geometrySphere = (geometry: SphereSource): MutableSphere =>
  Option.getOrElse(geometry.boundingSphere, () => geometry.computeBoundingSphere());

export const placedSphere = (ball: Ball, place: Mat4Like): MutableSphere =>
  ball.clone().applyMatrix4(place);

export const spriteSphere = (center: Vec2): MutableSphere => {
  const offset = Math.hypot(center.x - MIDPOINT, center.y - MIDPOINT);
  return createSphere(vec3(), Math.SQRT1_2 + offset);
};

export const instancesSphere = (
  geometry: SphereSource,
  count: number,
  readPlace: (index: number, place: ReturnType<typeof createMat4>) => unknown,
): MutableSphere => {
  const ball = geometrySphere(geometry);
  const total = createSphere().makeEmpty();
  const place = createMat4();
  for (let index = 0; index < count; index += STEP) {
    readPlace(index, place);
    total.union(placedSphere(ball, place));
  }
  return total;
};
