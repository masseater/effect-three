import {
  COLUMN_W_ROW_W,
  COLUMN_W_ROW_X,
  COLUMN_W_ROW_Y,
  COLUMN_W_ROW_Z,
  COLUMN_Y_ROW_W,
  COLUMN_Y_ROW_X,
  COLUMN_Y_ROW_Y,
  COLUMN_Y_ROW_Z,
  COLUMN_Z_ROW_W,
  COLUMN_Z_ROW_X,
  COLUMN_Z_ROW_Y,
  COLUMN_Z_ROW_Z,
  NOTHING,
  WHOLE,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";

import type { Mat4 } from "./contract.ts";

/** @hime5 effect-three.math.vec4.vec4 */
export interface Vec4 {
  readonly x: number;
  readonly y: number;
  readonly zz: number;
  readonly ww: number;
}

export const vec4 = (
  x = NOTHING,
  y = NOTHING,
  rest: Readonly<{ zz?: number; ww?: number }> = {},
): Vec4 => ({ x, y, zz: rest.zz ?? NOTHING, ww: rest.ww ?? WHOLE });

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
  if (len === NOTHING) {
    return vec4(NOTHING, NOTHING, { zz: 0, ww: 0 });
  }
  return vec4Scale(value, WHOLE / len);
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

export const vec4FromArray = (source: readonly number[], offset = NOTHING): Vec4 => ({
  x: source[offset] ?? NOTHING,
  y: source[offset + Y_OFFSET] ?? NOTHING,
  zz: source[offset + Z_OFFSET] ?? NOTHING,
  ww: source[offset + W_OFFSET] ?? WHOLE,
});

export const vec4Equals = (first: Vec4, second: Vec4): boolean =>
  first.x === second.x && first.y === second.y && first.zz === second.zz && first.ww === second.ww;

export const vec4ApplyMat4 = (vector: Vec4, mat: Mat4): Vec4 => ({
  x:
    mat[X_OFFSET] * vector.x +
    mat[COLUMN_Y_ROW_X] * vector.y +
    mat[COLUMN_Z_ROW_X] * vector.zz +
    mat[COLUMN_W_ROW_X] * vector.ww,
  y:
    mat[Y_OFFSET] * vector.x +
    mat[COLUMN_Y_ROW_Y] * vector.y +
    mat[COLUMN_Z_ROW_Y] * vector.zz +
    mat[COLUMN_W_ROW_Y] * vector.ww,
  zz:
    mat[Z_OFFSET] * vector.x +
    mat[COLUMN_Y_ROW_Z] * vector.y +
    mat[COLUMN_Z_ROW_Z] * vector.zz +
    mat[COLUMN_W_ROW_Z] * vector.ww,
  ww:
    mat[W_OFFSET] * vector.x +
    mat[COLUMN_Y_ROW_W] * vector.y +
    mat[COLUMN_Z_ROW_W] * vector.zz +
    mat[COLUMN_W_ROW_W] * vector.ww,
});
