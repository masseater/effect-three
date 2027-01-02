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
  VEC4_SIZE,
  WHOLE,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";

import type { Vec3 } from "#/types.ts";

import type { Mat3, Mat4, Quat } from "./contract.ts";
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
  rows[X_OFFSET],
  rows[W_OFFSET],
  rows[COLUMN_Y_ROW_Z],
  rows[Y_OFFSET],
  rows[COLUMN_Y_ROW_X],
  rows[COLUMN_Y_ROW_W],
  rows[Z_OFFSET],
  rows[COLUMN_Y_ROW_Y],
  rows[COLUMN_Z_ROW_X],
];

export const mat4MakeTranslation = (offset: Vec3): Mat4 => [
  WHOLE,
  NOTHING,
  NOTHING,
  NOTHING,
  NOTHING,
  WHOLE,
  NOTHING,
  NOTHING,
  NOTHING,
  NOTHING,
  WHOLE,
  NOTHING,
  offset.x,
  offset.y,
  offset.zz,
  WHOLE,
];

export const mat4MakeScale = (scale: Vec3): Mat4 => [
  scale.x,
  NOTHING,
  NOTHING,
  NOTHING,
  NOTHING,
  scale.y,
  NOTHING,
  NOTHING,
  NOTHING,
  NOTHING,
  scale.zz,
  NOTHING,
  NOTHING,
  NOTHING,
  NOTHING,
  WHOLE,
];

export const mat4MakeRotationX = (rad: number): Mat4 => {
  const cosVal = Math.cos(rad);
  const sinVal = Math.sin(rad);
  return [
    WHOLE,
    NOTHING,
    NOTHING,
    NOTHING,
    NOTHING,
    cosVal,
    sinVal,
    NOTHING,
    NOTHING,
    -sinVal,
    cosVal,
    NOTHING,
    NOTHING,
    NOTHING,
    NOTHING,
    WHOLE,
  ];
};

export const mat4MakeRotationY = (rad: number): Mat4 => {
  const cosVal = Math.cos(rad);
  const sinVal = Math.sin(rad);
  return [
    cosVal,
    NOTHING,
    -sinVal,
    NOTHING,
    NOTHING,
    WHOLE,
    NOTHING,
    NOTHING,
    sinVal,
    NOTHING,
    cosVal,
    NOTHING,
    NOTHING,
    NOTHING,
    NOTHING,
    WHOLE,
  ];
};

export const mat4MakeRotationZ = (rad: number): Mat4 => {
  const cosVal = Math.cos(rad);
  const sinVal = Math.sin(rad);
  return [
    cosVal,
    sinVal,
    NOTHING,
    NOTHING,
    -sinVal,
    cosVal,
    NOTHING,
    NOTHING,
    NOTHING,
    NOTHING,
    WHOLE,
    NOTHING,
    NOTHING,
    NOTHING,
    NOTHING,
    WHOLE,
  ];
};

export const mat4MakeRotationAxis = (axis: Vec3, rad: number): Mat4 => {
  const cosVal = Math.cos(rad);
  const sinVal = Math.sin(rad);
  const oneMinusCos = WHOLE - cosVal;
  const { x, y, zz } = axis;
  const tx = oneMinusCos * x;
  const ty = oneMinusCos * y;
  return [
    tx * x + cosVal,
    tx * y + sinVal * zz,
    tx * zz - sinVal * y,
    NOTHING,
    tx * y - sinVal * zz,
    ty * y + cosVal,
    ty * zz + sinVal * x,
    NOTHING,
    tx * zz + sinVal * y,
    ty * zz - sinVal * x,
    oneMinusCos * zz * zz + cosVal,
    NOTHING,
    NOTHING,
    NOTHING,
    NOTHING,
    WHOLE,
  ];
};

export const mat4MakeRotationFromQuat = (rotation: Quat): Mat4 =>
  mat4Compose(vec3(), rotation, vec3(WHOLE, WHOLE, WHOLE));

export const mat4MakeBasis = (xAxis: Vec3, yAxis: Vec3, zAxis: Vec3): Mat4 => [
  xAxis.x,
  xAxis.y,
  xAxis.zz,
  NOTHING,
  yAxis.x,
  yAxis.y,
  yAxis.zz,
  NOTHING,
  zAxis.x,
  zAxis.y,
  zAxis.zz,
  NOTHING,
  NOTHING,
  NOTHING,
  NOTHING,
  WHOLE,
];

export const mat4SetPosition = (mat: Mat4, pos: Vec3): Mat4 => [
  mat[X_OFFSET],
  mat[Y_OFFSET],
  mat[Z_OFFSET],
  mat[W_OFFSET],
  mat[COLUMN_Y_ROW_X],
  mat[COLUMN_Y_ROW_Y],
  mat[COLUMN_Y_ROW_Z],
  mat[COLUMN_Y_ROW_W],
  mat[COLUMN_Z_ROW_X],
  mat[COLUMN_Z_ROW_Y],
  mat[COLUMN_Z_ROW_Z],
  mat[COLUMN_Z_ROW_W],
  pos.x,
  pos.y,
  pos.zz,
  mat[COLUMN_W_ROW_W],
];

export const mat4Premultiply = (first: Mat4, second: Mat4): Mat4 => mat4Multiply(second, first);

export const vec3TransformDirection = (vector: Vec3, mat: Mat4): Vec3 =>
  vec3Normalize(
    vec3(
      mat[X_OFFSET] * vector.x + mat[COLUMN_Y_ROW_X] * vector.y + mat[COLUMN_Z_ROW_X] * vector.zz,
      mat[Y_OFFSET] * vector.x + mat[COLUMN_Y_ROW_Y] * vector.y + mat[COLUMN_Z_ROW_Y] * vector.zz,
      mat[Z_OFFSET] * vector.x + mat[COLUMN_Y_ROW_Z] * vector.y + mat[COLUMN_Z_ROW_Z] * vector.zz,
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
  if (current === NOTHING) {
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
  vec3(mat[COLUMN_W_ROW_X], mat[COLUMN_W_ROW_Y], mat[COLUMN_W_ROW_Z]);

export const vec3FromMatrixColumn = (mat: Mat4, index: number): Vec3 => {
  const off = index * VEC4_SIZE;
  return vec3(mat[off] ?? NOTHING, mat[off + Y_OFFSET] ?? NOTHING, mat[off + Z_OFFSET] ?? NOTHING);
};
