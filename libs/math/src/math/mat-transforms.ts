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

import type { Mat3, Mat4, Quat, Vec3 } from "#/types.ts";

import { mat4Compose, mat4Multiply, vec3ApplyMat4 } from "./mat.ts";
import { quatFromAxisAngle, vec3ApplyQuat } from "./rotation.ts";
import { clamp } from "./utils.ts";
import { vec3, vec3Length, vec3Normalize, vec3Scale } from "./vec3.ts";

/** @hime5 effect-three.math.mat-transforms.row-major-mat3 */
export type RowMajorMat3 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export const mat3FromRowMajor = (rows: RowMajorMat3): Mat3 => [
  rows[ZERO],
  rows[THREE],
  rows[SIX],
  rows[ONE],
  rows[FOUR],
  rows[SEVEN],
  rows[TWO],
  rows[FIVE],
  rows[EIGHT],
];

export const mat4MakeTranslation = (offset: Vec3): Mat4 => [
  ONE,
  ZERO,
  ZERO,
  ZERO,
  ZERO,
  ONE,
  ZERO,
  ZERO,
  ZERO,
  ZERO,
  ONE,
  ZERO,
  offset.x,
  offset.y,
  offset.zz,
  ONE,
];

export const mat4MakeScale = (scale: Vec3): Mat4 => [
  scale.x,
  ZERO,
  ZERO,
  ZERO,
  ZERO,
  scale.y,
  ZERO,
  ZERO,
  ZERO,
  ZERO,
  scale.zz,
  ZERO,
  ZERO,
  ZERO,
  ZERO,
  ONE,
];

export const mat4MakeRotationX = (rad: number): Mat4 => {
  const cosVal = Math.cos(rad);
  const sinVal = Math.sin(rad);
  return [
    ONE,
    ZERO,
    ZERO,
    ZERO,
    ZERO,
    cosVal,
    sinVal,
    ZERO,
    ZERO,
    -sinVal,
    cosVal,
    ZERO,
    ZERO,
    ZERO,
    ZERO,
    ONE,
  ];
};

export const mat4MakeRotationY = (rad: number): Mat4 => {
  const cosVal = Math.cos(rad);
  const sinVal = Math.sin(rad);
  return [
    cosVal,
    ZERO,
    -sinVal,
    ZERO,
    ZERO,
    ONE,
    ZERO,
    ZERO,
    sinVal,
    ZERO,
    cosVal,
    ZERO,
    ZERO,
    ZERO,
    ZERO,
    ONE,
  ];
};

export const mat4MakeRotationZ = (rad: number): Mat4 => {
  const cosVal = Math.cos(rad);
  const sinVal = Math.sin(rad);
  return [
    cosVal,
    sinVal,
    ZERO,
    ZERO,
    -sinVal,
    cosVal,
    ZERO,
    ZERO,
    ZERO,
    ZERO,
    ONE,
    ZERO,
    ZERO,
    ZERO,
    ZERO,
    ONE,
  ];
};

export const mat4MakeRotationAxis = (axis: Vec3, rad: number): Mat4 => {
  const cosVal = Math.cos(rad);
  const sinVal = Math.sin(rad);
  const oneMinusCos = ONE - cosVal;
  const { x, y, zz } = axis;
  const tx = oneMinusCos * x;
  const ty = oneMinusCos * y;
  return [
    tx * x + cosVal,
    tx * y + sinVal * zz,
    tx * zz - sinVal * y,
    ZERO,
    tx * y - sinVal * zz,
    ty * y + cosVal,
    ty * zz + sinVal * x,
    ZERO,
    tx * zz + sinVal * y,
    ty * zz - sinVal * x,
    oneMinusCos * zz * zz + cosVal,
    ZERO,
    ZERO,
    ZERO,
    ZERO,
    ONE,
  ];
};

export const mat4MakeRotationFromQuat = (rotation: Quat): Mat4 =>
  mat4Compose(vec3(), rotation, vec3(ONE, ONE, ONE));

export const mat4MakeBasis = (xAxis: Vec3, yAxis: Vec3, zAxis: Vec3): Mat4 => [
  xAxis.x,
  xAxis.y,
  xAxis.zz,
  ZERO,
  yAxis.x,
  yAxis.y,
  yAxis.zz,
  ZERO,
  zAxis.x,
  zAxis.y,
  zAxis.zz,
  ZERO,
  ZERO,
  ZERO,
  ZERO,
  ONE,
];

export const mat4SetPosition = (mat: Mat4, pos: Vec3): Mat4 => [
  mat[ZERO],
  mat[ONE],
  mat[TWO],
  mat[THREE],
  mat[FOUR],
  mat[FIVE],
  mat[SIX],
  mat[SEVEN],
  mat[EIGHT],
  mat[NINE],
  mat[TEN],
  mat[ELEVEN],
  pos.x,
  pos.y,
  pos.zz,
  mat[FIFTEEN],
];

export const mat4Premultiply = (first: Mat4, second: Mat4): Mat4 => mat4Multiply(second, first);

export const vec3TransformDirection = (vector: Vec3, mat: Mat4): Vec3 =>
  vec3Normalize(
    vec3(
      mat[ZERO] * vector.x + mat[FOUR] * vector.y + mat[EIGHT] * vector.zz,
      mat[ONE] * vector.x + mat[FIVE] * vector.y + mat[NINE] * vector.zz,
      mat[TWO] * vector.x + mat[SIX] * vector.y + mat[TEN] * vector.zz,
    ),
  );

export const vec3ApplyAxisAngle = (vector: Vec3, axis: Vec3, angle: number): Vec3 =>
  vec3ApplyQuat(vector, quatFromAxisAngle(axis, angle));

export const vec3SetLength = (vector: Vec3, len: number): Vec3 =>
  vec3Scale(vec3Normalize(vector), len);

export const vec3ClampLength = (
  vector: Vec3,
  bounds: Readonly<{ min: number; max: number }>,
): Vec3 => {
  const current = vec3Length(vector);
  if (current === ZERO) {
    return vec3();
  }
  const target = clamp(current, bounds.min, bounds.max);
  return vec3Scale(vector, target / current);
};

export const vec3Project = (
  vector: Vec3,
  camera: Readonly<{ matrixWorldInverse: Mat4; projectionMatrix: Mat4 }>,
): Vec3 => vec3ApplyMat4(vec3ApplyMat4(vector, camera.matrixWorldInverse), camera.projectionMatrix);

export const vec3FromMatrixPosition = (mat: Mat4): Vec3 =>
  vec3(mat[TWELVE], mat[THIRTEEN], mat[FOURTEEN]);

export const vec3FromMatrixColumn = (mat: Mat4, index: number): Vec3 => {
  const off = index * FOUR;
  return vec3(mat[off] ?? ZERO, mat[off + ONE] ?? ZERO, mat[off + TWO] ?? ZERO);
};
