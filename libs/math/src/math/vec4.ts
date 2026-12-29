import {
  EIGHT,
  ELEVEN,
  FIFTEEN,
  FIVE,
  FOUR,
  FOURTEEN,
  NINE,
  ONE,
  SEVEN,
  SIX,
  TEN,
  THIRTEEN,
  THREE,
  TWELVE,
  TWO,
  ZERO,
} from "@effect-three/core/numbers";

import type { Mat4 } from "#/types.ts";

/** @hime5 effect-three.math.vec4.vec4 */
export interface Vec4 {
  readonly x: number;
  readonly y: number;
  readonly zz: number;
  readonly ww: number;
}

export const vec4 = (
  x = ZERO,
  y = ZERO,
  rest: Readonly<{ zz?: number; ww?: number }> = {},
): Vec4 => ({ x, y, zz: rest.zz ?? ZERO, ww: rest.ww ?? ONE });

export const vec4Add = (first: Vec4, second: Vec4): Vec4 => ({
  x: first.x + second.x,
  y: first.y + second.y,
  zz: first.zz + second.zz,
  ww: first.ww + second.ww,
});

export const vec4Sub = (first: Vec4, second: Vec4): Vec4 => ({
  x: first.x - second.x,
  y: first.y - second.y,
  zz: first.zz - second.zz,
  ww: first.ww - second.ww,
});

export const vec4Scale = (value: Vec4, scalar: number): Vec4 => ({
  x: value.x * scalar,
  y: value.y * scalar,
  zz: value.zz * scalar,
  ww: value.ww * scalar,
});

export const vec4Dot = (first: Vec4, second: Vec4): number =>
  first.x * second.x + first.y * second.y + first.zz * second.zz + first.ww * second.ww;

export const vec4LengthSq = (value: Vec4): number => vec4Dot(value, value);

export const vec4Length = (value: Vec4): number => Math.sqrt(vec4LengthSq(value));

export const vec4Normalize = (value: Vec4): Vec4 => {
  const len = vec4Length(value);
  if (len === ZERO) {
    return vec4(ZERO, ZERO, { zz: ZERO, ww: ZERO });
  }
  return vec4Scale(value, ONE / len);
};

export const vec4Lerp = (first: Vec4, second: Vec4, alpha: number): Vec4 => ({
  x: first.x + (second.x - first.x) * alpha,
  y: first.y + (second.y - first.y) * alpha,
  zz: first.zz + (second.zz - first.zz) * alpha,
  ww: first.ww + (second.ww - first.ww) * alpha,
});

export const vec4ToArray = (value: Vec4): readonly [number, number, number, number] => [
  value.x,
  value.y,
  value.zz,
  value.ww,
];

export const vec4FromArray = (source: readonly number[], offset = ZERO): Vec4 => ({
  x: source[offset] ?? ZERO,
  y: source[offset + ONE] ?? ZERO,
  zz: source[offset + TWO] ?? ZERO,
  ww: source[offset + THREE] ?? ONE,
});

export const vec4Equals = (first: Vec4, second: Vec4): boolean =>
  first.x === second.x && first.y === second.y && first.zz === second.zz && first.ww === second.ww;

export const vec4ApplyMat4 = (vector: Vec4, mat: Mat4): Vec4 => ({
  x: mat[ZERO] * vector.x + mat[FOUR] * vector.y + mat[EIGHT] * vector.zz + mat[TWELVE] * vector.ww,
  y: mat[ONE] * vector.x + mat[FIVE] * vector.y + mat[NINE] * vector.zz + mat[THIRTEEN] * vector.ww,
  zz: mat[TWO] * vector.x + mat[SIX] * vector.y + mat[TEN] * vector.zz + mat[FOURTEEN] * vector.ww,
  ww:
    mat[THREE] * vector.x +
    mat[SEVEN] * vector.y +
    mat[ELEVEN] * vector.zz +
    mat[FIFTEEN] * vector.ww,
});
