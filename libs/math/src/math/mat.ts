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
  MAT4_SIZE,
  NOTHING,
  PAIR_SIZE,
  STEP,
  VEC4_SIZE,
  WHOLE,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Predicate } from "effect";

import type { Vec3 } from "#/types.ts";

import type { Mat3, Mat4, Quat } from "./contract.ts";

/** @hime5 effect-three.math.mat.mat2 */
type Mat2 = readonly [number, number, number, number];

/** @hime5 effect-three.math.mat.quad */
type Quad = readonly [number, number, number, number];

const row0 = (mat: Mat4): Quad => [
  mat[X_OFFSET],
  mat[COLUMN_Y_ROW_X],
  mat[COLUMN_Z_ROW_X],
  mat[COLUMN_W_ROW_X],
];

const row1 = (mat: Mat4): Quad => [
  mat[Y_OFFSET],
  mat[COLUMN_Y_ROW_Y],
  mat[COLUMN_Z_ROW_Y],
  mat[COLUMN_W_ROW_Y],
];

const row2 = (mat: Mat4): Quad => [
  mat[Z_OFFSET],
  mat[COLUMN_Y_ROW_Z],
  mat[COLUMN_Z_ROW_Z],
  mat[COLUMN_W_ROW_Z],
];

const row3 = (mat: Mat4): Quad => [
  mat[W_OFFSET],
  mat[COLUMN_Y_ROW_W],
  mat[COLUMN_Z_ROW_W],
  mat[COLUMN_W_ROW_W],
];

const dot4 = (first: Quad, second: Quad): number =>
  first[X_OFFSET] * second[X_OFFSET] +
  first[Y_OFFSET] * second[Y_OFFSET] +
  first[Z_OFFSET] * second[Z_OFFSET] +
  first[W_OFFSET] * second[W_OFFSET];

export const quatBasis = (
  rotation: Quat,
): readonly [number, number, number, number, number, number, number, number, number] => {
  const x2 = rotation.x + rotation.x;
  const y2 = rotation.y + rotation.y;
  const z2 = rotation.zz + rotation.zz;
  const xx = rotation.x * x2;
  const yy = rotation.y * y2;
  const zz = rotation.zz * z2;
  const pairs = {
    xy: rotation.x * y2,
    xz: rotation.x * z2,
    yz: rotation.y * z2,
    wx: rotation.ww * x2,
    wy: rotation.ww * y2,
    wz: rotation.ww * z2,
  };
  return [
    WHOLE - (yy + zz),
    pairs.xy - pairs.wz,
    pairs.xz + pairs.wy,
    pairs.xy + pairs.wz,
    WHOLE - (xx + zz),
    pairs.yz - pairs.wx,
    pairs.xz - pairs.wy,
    pairs.yz + pairs.wx,
    WHOLE - (xx + yy),
  ];
};

const det3x3 = (
  first: readonly [number, number, number],
  second: readonly [number, number, number],
  third: readonly [number, number, number],
): number => {
  const [a0, a1, a2] = first;
  const [b0, b1, b2] = second;
  const [c0, c1, c2] = third;
  return a0 * (b1 * c2 - b2 * c1) - a1 * (b0 * c2 - b2 * c0) + a2 * (b0 * c1 - b1 * c0);
};

const pickCols = (row: Quad, skipCol: number): readonly [number, number, number] => {
  const cols: number[] = [];
  for (let colIdx = 0; colIdx < VEC4_SIZE; colIdx += STEP) {
    if (colIdx !== skipCol) {
      cols.push(row[colIdx] ?? NOTHING);
    }
  }
  return [cols[X_OFFSET] ?? NOTHING, cols[Y_OFFSET] ?? NOTHING, cols[Z_OFFSET] ?? NOTHING];
};

const minor3 = (
  rows: readonly [Quad, Quad, Quad, Quad],
  skipRow: number,
  skipCol: number,
): number => {
  const picked: (readonly [number, number, number])[] = [];
  for (let rowIdx = 0; rowIdx < VEC4_SIZE; rowIdx += STEP) {
    const row = rows[rowIdx];
    if (rowIdx !== skipRow && Predicate.isNotUndefined(row)) {
      picked.push(pickCols(row, skipCol));
    }
  }
  return det3x3(
    picked[X_OFFSET] ?? [NOTHING, NOTHING, NOTHING],
    picked[Y_OFFSET] ?? [NOTHING, NOTHING, NOTHING],
    picked[Z_OFFSET] ?? [NOTHING, NOTHING, NOTHING],
  );
};

const cofactorAt = (
  rows: readonly [Quad, Quad, Quad, Quad],
  rowIdx: number,
  colIdx: number,
): number => {
  const raw = minor3(rows, rowIdx, colIdx);
  if ((rowIdx + colIdx) % PAIR_SIZE === NOTHING) {
    return raw;
  }
  return -raw;
};

const mat4Rows = (mat: Mat4): readonly [Quad, Quad, Quad, Quad] => [
  row0(mat),
  row1(mat),
  row2(mat),
  row3(mat),
];

export const mat2Identity = (): Mat2 => [WHOLE, NOTHING, NOTHING, WHOLE];

export const mat3Identity = (): Mat3 => [
  WHOLE,
  NOTHING,
  NOTHING,
  NOTHING,
  WHOLE,
  NOTHING,
  NOTHING,
  NOTHING,
  WHOLE,
];

export const mat4Identity = (): Mat4 => [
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
  NOTHING,
  NOTHING,
  NOTHING,
  WHOLE,
];

export const mat4Multiply = (first: Mat4, second: Mat4): Mat4 => {
  const rows = mat4Rows(first);
  const c0: Quad = [second[X_OFFSET], second[Y_OFFSET], second[Z_OFFSET], second[W_OFFSET]];
  const c1: Quad = [
    second[COLUMN_Y_ROW_X],
    second[COLUMN_Y_ROW_Y],
    second[COLUMN_Y_ROW_Z],
    second[COLUMN_Y_ROW_W],
  ];
  const c2: Quad = [
    second[COLUMN_Z_ROW_X],
    second[COLUMN_Z_ROW_Y],
    second[COLUMN_Z_ROW_Z],
    second[COLUMN_Z_ROW_W],
  ];
  const c3: Quad = [
    second[COLUMN_W_ROW_X],
    second[COLUMN_W_ROW_Y],
    second[COLUMN_W_ROW_Z],
    second[COLUMN_W_ROW_W],
  ];
  return [
    dot4(rows[X_OFFSET], c0),
    dot4(rows[Y_OFFSET], c0),
    dot4(rows[Z_OFFSET], c0),
    dot4(rows[W_OFFSET], c0),
    dot4(rows[X_OFFSET], c1),
    dot4(rows[Y_OFFSET], c1),
    dot4(rows[Z_OFFSET], c1),
    dot4(rows[W_OFFSET], c1),
    dot4(rows[X_OFFSET], c2),
    dot4(rows[Y_OFFSET], c2),
    dot4(rows[Z_OFFSET], c2),
    dot4(rows[W_OFFSET], c2),
    dot4(rows[X_OFFSET], c3),
    dot4(rows[Y_OFFSET], c3),
    dot4(rows[Z_OFFSET], c3),
    dot4(rows[W_OFFSET], c3),
  ];
};

export const mat4Determinant = (mat: Mat4): number => {
  const rows = mat4Rows(mat);
  return (
    mat[X_OFFSET] * cofactorAt(rows, X_OFFSET, X_OFFSET) +
    mat[Y_OFFSET] * cofactorAt(rows, Y_OFFSET, X_OFFSET) +
    mat[Z_OFFSET] * cofactorAt(rows, Z_OFFSET, X_OFFSET) +
    mat[W_OFFSET] * cofactorAt(rows, W_OFFSET, X_OFFSET)
  );
};

export const mat4Invert = (mat: Mat4): Mat4 => {
  const rows = mat4Rows(mat);
  const det = mat4Determinant(mat);
  if (det === NOTHING) {
    return mat4Identity();
  }
  const inv = WHOLE / det;
  const cof = (rowIdx: number, colIdx: number): number => cofactorAt(rows, rowIdx, colIdx) * inv;
  return [
    cof(X_OFFSET, X_OFFSET),
    cof(X_OFFSET, Y_OFFSET),
    cof(X_OFFSET, Z_OFFSET),
    cof(X_OFFSET, W_OFFSET),
    cof(Y_OFFSET, X_OFFSET),
    cof(Y_OFFSET, Y_OFFSET),
    cof(Y_OFFSET, Z_OFFSET),
    cof(Y_OFFSET, W_OFFSET),
    cof(Z_OFFSET, X_OFFSET),
    cof(Z_OFFSET, Y_OFFSET),
    cof(Z_OFFSET, Z_OFFSET),
    cof(Z_OFFSET, W_OFFSET),
    cof(W_OFFSET, X_OFFSET),
    cof(W_OFFSET, Y_OFFSET),
    cof(W_OFFSET, Z_OFFSET),
    cof(W_OFFSET, W_OFFSET),
  ];
};

export const mat4Compose = (position: Vec3, rotation: Quat, scale: Vec3): Mat4 => {
  const [m11, m12, m13, m21, m22, m23, m31, m32, m33] = quatBasis(rotation);
  return [
    m11 * scale.x,
    m21 * scale.x,
    m31 * scale.x,
    NOTHING,
    m12 * scale.y,
    m22 * scale.y,
    m32 * scale.y,
    NOTHING,
    m13 * scale.zz,
    m23 * scale.zz,
    m33 * scale.zz,
    NOTHING,
    position.x,
    position.y,
    position.zz,
    WHOLE,
  ];
};

export const vec3ApplyMat4 = (vector: Vec3, mat: Mat4): Vec3 => {
  const denom =
    mat[W_OFFSET] * vector.x +
    mat[COLUMN_Y_ROW_W] * vector.y +
    mat[COLUMN_Z_ROW_W] * vector.zz +
    mat[COLUMN_W_ROW_W];
  let inv = 1;
  if (denom !== NOTHING) {
    inv = WHOLE / denom;
  }
  return {
    x:
      (mat[X_OFFSET] * vector.x +
        mat[COLUMN_Y_ROW_X] * vector.y +
        mat[COLUMN_Z_ROW_X] * vector.zz +
        mat[COLUMN_W_ROW_X]) *
      inv,
    y:
      (mat[Y_OFFSET] * vector.x +
        mat[COLUMN_Y_ROW_Y] * vector.y +
        mat[COLUMN_Z_ROW_Y] * vector.zz +
        mat[COLUMN_W_ROW_Y]) *
      inv,
    zz:
      (mat[Z_OFFSET] * vector.x +
        mat[COLUMN_Y_ROW_Z] * vector.y +
        mat[COLUMN_Z_ROW_Z] * vector.zz +
        mat[COLUMN_W_ROW_Z]) *
      inv,
  };
};

export const mat4ToFloat32 = (mat: Mat4): Float32Array => {
  const out = new Float32Array(MAT4_SIZE);
  for (let index = 0; index < MAT4_SIZE; index += STEP) {
    out[index] = mat[index] ?? NOTHING;
  }
  return out;
};
