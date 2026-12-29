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
  SIXTEEN,
  TEN,
  THIRTEEN,
  THREE,
  TWELVE,
  TWO,
  ZERO,
} from "@effect-three/core/numbers";
import { Predicate } from "effect";

import type { Mat3, Mat4, Quat, Vec3 } from "#/types.ts";

/** @hime5 effect-three.math.mat.mat2 */
type Mat2 = readonly [number, number, number, number];

/** @hime5 effect-three.math.mat.quad */
type Quad = readonly [number, number, number, number];

const row0 = (mat: Mat4): Quad => [mat[ZERO], mat[FOUR], mat[EIGHT], mat[TWELVE]];

const row1 = (mat: Mat4): Quad => [mat[ONE], mat[FIVE], mat[NINE], mat[THIRTEEN]];

const row2 = (mat: Mat4): Quad => [mat[TWO], mat[SIX], mat[TEN], mat[FOURTEEN]];

const row3 = (mat: Mat4): Quad => [mat[THREE], mat[SEVEN], mat[ELEVEN], mat[FIFTEEN]];

const dot4 = (first: Quad, second: Quad): number =>
  first[ZERO] * second[ZERO] +
  first[ONE] * second[ONE] +
  first[TWO] * second[TWO] +
  first[THREE] * second[THREE];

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
    ONE - (yy + zz),
    pairs.xy - pairs.wz,
    pairs.xz + pairs.wy,
    pairs.xy + pairs.wz,
    ONE - (xx + zz),
    pairs.yz - pairs.wx,
    pairs.xz - pairs.wy,
    pairs.yz + pairs.wx,
    ONE - (xx + yy),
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
  for (let colIdx = ZERO; colIdx < FOUR; colIdx += ONE) {
    if (colIdx !== skipCol) {
      cols.push(row[colIdx] ?? ZERO);
    }
  }
  return [cols[ZERO] ?? ZERO, cols[ONE] ?? ZERO, cols[TWO] ?? ZERO];
};

const minor3 = (
  rows: readonly [Quad, Quad, Quad, Quad],
  skipRow: number,
  skipCol: number,
): number => {
  const picked: (readonly [number, number, number])[] = [];
  for (let rowIdx = ZERO; rowIdx < FOUR; rowIdx += ONE) {
    const row = rows[rowIdx];
    if (rowIdx !== skipRow && Predicate.isNotUndefined(row)) {
      picked.push(pickCols(row, skipCol));
    }
  }
  return det3x3(
    picked[ZERO] ?? [ZERO, ZERO, ZERO],
    picked[ONE] ?? [ZERO, ZERO, ZERO],
    picked[TWO] ?? [ZERO, ZERO, ZERO],
  );
};

const cofactorAt = (
  rows: readonly [Quad, Quad, Quad, Quad],
  rowIdx: number,
  colIdx: number,
): number => {
  const raw = minor3(rows, rowIdx, colIdx);
  if ((rowIdx + colIdx) % TWO === ZERO) {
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

export const mat2Identity = (): Mat2 => [ONE, ZERO, ZERO, ONE];

export const mat3Identity = (): Mat3 => [ONE, ZERO, ZERO, ZERO, ONE, ZERO, ZERO, ZERO, ONE];

export const mat4Identity = (): Mat4 => [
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
  ZERO,
  ZERO,
  ZERO,
  ONE,
];

export const mat4Multiply = (first: Mat4, second: Mat4): Mat4 => {
  const rows = mat4Rows(first);
  const c0: Quad = [second[ZERO], second[ONE], second[TWO], second[THREE]];
  const c1: Quad = [second[FOUR], second[FIVE], second[SIX], second[SEVEN]];
  const c2: Quad = [second[EIGHT], second[NINE], second[TEN], second[ELEVEN]];
  const c3: Quad = [second[TWELVE], second[THIRTEEN], second[FOURTEEN], second[FIFTEEN]];
  return [
    dot4(rows[ZERO], c0),
    dot4(rows[ONE], c0),
    dot4(rows[TWO], c0),
    dot4(rows[THREE], c0),
    dot4(rows[ZERO], c1),
    dot4(rows[ONE], c1),
    dot4(rows[TWO], c1),
    dot4(rows[THREE], c1),
    dot4(rows[ZERO], c2),
    dot4(rows[ONE], c2),
    dot4(rows[TWO], c2),
    dot4(rows[THREE], c2),
    dot4(rows[ZERO], c3),
    dot4(rows[ONE], c3),
    dot4(rows[TWO], c3),
    dot4(rows[THREE], c3),
  ];
};

export const mat4Determinant = (mat: Mat4): number => {
  const rows = mat4Rows(mat);
  return (
    mat[ZERO] * cofactorAt(rows, ZERO, ZERO) +
    mat[ONE] * cofactorAt(rows, ONE, ZERO) +
    mat[TWO] * cofactorAt(rows, TWO, ZERO) +
    mat[THREE] * cofactorAt(rows, THREE, ZERO)
  );
};

export const mat4Invert = (mat: Mat4): Mat4 => {
  const rows = mat4Rows(mat);
  const det = mat4Determinant(mat);
  if (det === ZERO) {
    return mat4Identity();
  }
  const inv = ONE / det;
  const cof = (rowIdx: number, colIdx: number): number => cofactorAt(rows, rowIdx, colIdx) * inv;
  return [
    cof(ZERO, ZERO),
    cof(ZERO, ONE),
    cof(ZERO, TWO),
    cof(ZERO, THREE),
    cof(ONE, ZERO),
    cof(ONE, ONE),
    cof(ONE, TWO),
    cof(ONE, THREE),
    cof(TWO, ZERO),
    cof(TWO, ONE),
    cof(TWO, TWO),
    cof(TWO, THREE),
    cof(THREE, ZERO),
    cof(THREE, ONE),
    cof(THREE, TWO),
    cof(THREE, THREE),
  ];
};

export const mat4Compose = (position: Vec3, rotation: Quat, scale: Vec3): Mat4 => {
  const [m11, m12, m13, m21, m22, m23, m31, m32, m33] = quatBasis(rotation);
  return [
    m11 * scale.x,
    m21 * scale.x,
    m31 * scale.x,
    ZERO,
    m12 * scale.y,
    m22 * scale.y,
    m32 * scale.y,
    ZERO,
    m13 * scale.zz,
    m23 * scale.zz,
    m33 * scale.zz,
    ZERO,
    position.x,
    position.y,
    position.zz,
    ONE,
  ];
};

export const vec3ApplyMat4 = (vector: Vec3, mat: Mat4): Vec3 => {
  const denom =
    mat[THREE] * vector.x + mat[SEVEN] * vector.y + mat[ELEVEN] * vector.zz + mat[FIFTEEN];
  let inv = ONE;
  if (denom !== ZERO) {
    inv = ONE / denom;
  }
  return {
    x: (mat[ZERO] * vector.x + mat[FOUR] * vector.y + mat[EIGHT] * vector.zz + mat[TWELVE]) * inv,
    y: (mat[ONE] * vector.x + mat[FIVE] * vector.y + mat[NINE] * vector.zz + mat[THIRTEEN]) * inv,
    zz: (mat[TWO] * vector.x + mat[SIX] * vector.y + mat[TEN] * vector.zz + mat[FOURTEEN]) * inv,
  };
};

export const mat4ToFloat32 = (mat: Mat4): Float32Array => {
  const out = new Float32Array(SIXTEEN);
  for (let index = ZERO; index < SIXTEEN; index += ONE) {
    out[index] = mat[index] ?? ZERO;
  }
  return out;
};
