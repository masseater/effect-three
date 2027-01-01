import { ONE, ZERO } from "@effect-three/core/numbers";
import { mat3FromRowMajor, mat3Identity } from "@effect-three/math/math";
import { Predicate } from "effect";

import type { Mat3, Vec2 } from "#/types.ts";

/** @hime5 effect-three.textures.uv-matrix.placement */
export interface UvPlacement {
  readonly offset: Vec2;
  readonly repeat: Vec2;
  readonly center: Vec2;
  readonly rotation: number;
}

/** @hime5 effect-three.textures.uv-matrix.untouched */
const UNTOUCHED: Mat3 = mat3Identity();

export const uvMatrixOf = ({ offset, repeat, center, rotation }: UvPlacement): Mat3 => {
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  return mat3FromRowMajor([
    repeat.x * cos,
    repeat.x * sin,
    -repeat.x * (cos * center.x + sin * center.y) + center.x + offset.x,
    -repeat.y * sin,
    repeat.y * cos,
    -repeat.y * (cos * center.y - sin * center.x) + center.y + offset.y,
    ZERO,
    ZERO,
    ONE,
  ]);
};

export const placeUv = ({ offset, repeat, center, rotation }: Partial<UvPlacement>): Mat3 => {
  const isMoved = Predicate.isNotUndefined(offset) || Predicate.isNotUndefined(repeat);
  if (!isMoved && Predicate.isUndefined(rotation)) {
    return UNTOUCHED;
  }
  return uvMatrixOf({
    offset: offset ?? { x: ZERO, y: ZERO },
    repeat: repeat ?? { x: ONE, y: ONE },
    center: center ?? { x: ZERO, y: ZERO },
    rotation: rotation ?? ZERO,
  });
};
