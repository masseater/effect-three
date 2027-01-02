import {
  BOX_CORNERS,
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
  MIDPOINT,
  NOTHING,
  QUARTER_SHARE,
  STEP,
  TWICE,
  VEC2_SIZE,
  VEC3_SIZE,
  VEC4_SIZE,
  WHOLE,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Number as EffNumber, Option } from "effect";

import type { Box3, Plane, Sphere, Vec3 } from "#/types.ts";

import type { Ray, Triangle } from "./bounds.ts";
import { box3Empty, box3ExpandByPoint } from "./bounds.ts";
import type { Mat3, Mat4, Quat } from "./contract.ts";
import { mat3Identity, mat4Determinant } from "./mat.ts";
import { vec3, vec3Add, vec3Cross, vec3Dot, vec3Length, vec3Scale, vec3Sub } from "./vec3.ts";

/** @hime5 effect-three.math.extra.sh-zonal-weight */
const SH_ZONAL_WEIGHT = 3;

/** @hime5 effect-three.math.extra.band-table */
const BAND = { yz: 5, zz: 6, xz: 7 } as const;

/** @hime5 effect-three.math.extra.ray-eps */
const RAY_EPS = 1e-8;

/** @hime5 effect-three.math.extra.sh-c0 */
const SH_C0 = 0.282095;

/** @hime5 effect-three.math.extra.sh-c1 */
const SH_C1 = 0.488603;

/** @hime5 effect-three.math.extra.sh-c2 */
const SH_C2 = 1.092548;

/** @hime5 effect-three.math.extra.sh-c3 */
const SH_C3 = 0.315392;

/** @hime5 effect-three.math.extra.sh-c4 */
const SH_C4 = 0.546274;

const readUpper3 = (
  mat: Mat4,
): Readonly<{
  m11: number;
  m12: number;
  m13: number;
  m21: number;
  m22: number;
  m23: number;
  m31: number;
  m32: number;
  m33: number;
}> => ({
  m11: mat[X_OFFSET],
  m12: mat[COLUMN_Y_ROW_X],
  m13: mat[COLUMN_Z_ROW_X],
  m21: mat[Y_OFFSET],
  m22: mat[COLUMN_Y_ROW_Y],
  m23: mat[COLUMN_Z_ROW_Y],
  m31: mat[Z_OFFSET],
  m32: mat[COLUMN_Y_ROW_Z],
  m33: mat[COLUMN_Z_ROW_Z],
});

const quatFromMajorDiag = (mat: Mat4): Quat => {
  const { m11, m12, m13, m21, m22, m23, m31, m32, m33 } = readUpper3(mat);
  if (m11 > m22 && m11 > m33) {
    const scale = TWICE * Math.sqrt(WHOLE + m11 - m22 - m33);
    return {
      x: QUARTER_SHARE * scale,
      y: (m12 + m21) / scale,
      zz: (m13 + m31) / scale,
      ww: (m32 - m23) / scale,
    };
  }
  if (m22 > m33) {
    const scale = TWICE * Math.sqrt(WHOLE + m22 - m11 - m33);
    return {
      x: (m12 + m21) / scale,
      y: QUARTER_SHARE * scale,
      zz: (m23 + m32) / scale,
      ww: (m13 - m31) / scale,
    };
  }
  const scale = TWICE * Math.sqrt(WHOLE + m33 - m11 - m22);
  return {
    x: (m13 + m31) / scale,
    y: (m23 + m32) / scale,
    zz: QUARTER_SHARE * scale,
    ww: (m21 - m12) / scale,
  };
};

export const quatFromRotationMatrix = (mat: Mat4): Quat => {
  const trace = mat[X_OFFSET] + mat[COLUMN_Y_ROW_Y] + mat[COLUMN_Z_ROW_Z];
  if (trace > NOTHING) {
    const scale = MIDPOINT / Math.sqrt(trace + STEP);
    return {
      x: (mat[COLUMN_Y_ROW_Z] - mat[COLUMN_Z_ROW_Y]) * scale,
      y: (mat[COLUMN_Z_ROW_X] - mat[Z_OFFSET]) * scale,
      zz: (mat[Y_OFFSET] - mat[COLUMN_Y_ROW_X]) * scale,
      ww: QUARTER_SHARE / scale,
    };
  }
  return quatFromMajorDiag(mat);
};

export const mat4Transpose = (mat: Mat4): Mat4 => [
  mat[X_OFFSET],
  mat[COLUMN_Y_ROW_X],
  mat[COLUMN_Z_ROW_X],
  mat[COLUMN_W_ROW_X],
  mat[Y_OFFSET],
  mat[COLUMN_Y_ROW_Y],
  mat[COLUMN_Z_ROW_Y],
  mat[COLUMN_W_ROW_Y],
  mat[Z_OFFSET],
  mat[COLUMN_Y_ROW_Z],
  mat[COLUMN_Z_ROW_Z],
  mat[COLUMN_W_ROW_Z],
  mat[W_OFFSET],
  mat[COLUMN_Y_ROW_W],
  mat[COLUMN_Z_ROW_W],
  mat[COLUMN_W_ROW_W],
];

const safeInverse = (value: number): number => {
  if (value === NOTHING) {
    return NOTHING;
  }
  return WHOLE / value;
};

export const mat4Decompose = (
  mat: Mat4,
): Readonly<{ position: Vec3; quaternion: Quat; scale: Vec3 }> => {
  let sx = vec3Length(vec3(mat[X_OFFSET], mat[Y_OFFSET], mat[Z_OFFSET]));
  const sy = vec3Length(vec3(mat[COLUMN_Y_ROW_X], mat[COLUMN_Y_ROW_Y], mat[COLUMN_Y_ROW_Z]));
  const sz = vec3Length(vec3(mat[COLUMN_Z_ROW_X], mat[COLUMN_Z_ROW_Y], mat[COLUMN_Z_ROW_Z]));
  if (mat4Determinant(mat) < NOTHING) {
    sx = -sx;
  }
  const invX = safeInverse(sx);
  const invY = safeInverse(sy);
  const invZ = safeInverse(sz);
  const rotMat: Mat4 = [
    mat[X_OFFSET] * invX,
    mat[Y_OFFSET] * invX,
    mat[Z_OFFSET] * invX,
    NOTHING,
    mat[COLUMN_Y_ROW_X] * invY,
    mat[COLUMN_Y_ROW_Y] * invY,
    mat[COLUMN_Y_ROW_Z] * invY,
    NOTHING,
    mat[COLUMN_Z_ROW_X] * invZ,
    mat[COLUMN_Z_ROW_Y] * invZ,
    mat[COLUMN_Z_ROW_Z] * invZ,
    NOTHING,
    NOTHING,
    NOTHING,
    NOTHING,
    WHOLE,
  ];
  return {
    position: vec3(mat[COLUMN_W_ROW_X], mat[COLUMN_W_ROW_Y], mat[COLUMN_W_ROW_Z]),
    quaternion: quatFromRotationMatrix(rotMat),
    scale: vec3(sx, sy, sz),
  };
};

export const mat3FromMat4 = (mat: Mat4): Mat3 => [
  mat[X_OFFSET],
  mat[Y_OFFSET],
  mat[Z_OFFSET],
  mat[COLUMN_Y_ROW_X],
  mat[COLUMN_Y_ROW_Y],
  mat[COLUMN_Y_ROW_Z],
  mat[COLUMN_Z_ROW_X],
  mat[COLUMN_Z_ROW_Y],
  mat[COLUMN_Z_ROW_Z],
];

export const mat3Determinant = (mat: Mat3): number =>
  mat[X_OFFSET] * mat[COLUMN_Y_ROW_X] * mat[COLUMN_Z_ROW_X] -
  mat[X_OFFSET] * mat[COLUMN_Y_ROW_Y] * mat[COLUMN_Y_ROW_W] -
  mat[Y_OFFSET] * mat[W_OFFSET] * mat[COLUMN_Z_ROW_X] +
  mat[Y_OFFSET] * mat[COLUMN_Y_ROW_Y] * mat[COLUMN_Y_ROW_Z] +
  mat[Z_OFFSET] * mat[W_OFFSET] * mat[COLUMN_Y_ROW_W] -
  mat[Z_OFFSET] * mat[COLUMN_Y_ROW_X] * mat[COLUMN_Y_ROW_Z];

export const mat3Transpose = (mat: Mat3): Mat3 => [
  mat[X_OFFSET],
  mat[W_OFFSET],
  mat[COLUMN_Y_ROW_Z],
  mat[Y_OFFSET],
  mat[COLUMN_Y_ROW_X],
  mat[COLUMN_Y_ROW_W],
  mat[Z_OFFSET],
  mat[COLUMN_Y_ROW_Y],
  mat[COLUMN_Z_ROW_X],
];

const mat3Cofactors = (mat: Mat3): readonly [number, number, number] => [
  mat[COLUMN_Z_ROW_X] * mat[COLUMN_Y_ROW_X] - mat[COLUMN_Y_ROW_W] * mat[COLUMN_Y_ROW_Y],
  mat[COLUMN_Y_ROW_Y] * mat[COLUMN_Y_ROW_Z] - mat[COLUMN_Z_ROW_X] * mat[W_OFFSET],
  mat[COLUMN_Y_ROW_W] * mat[W_OFFSET] - mat[COLUMN_Y_ROW_X] * mat[COLUMN_Y_ROW_Z],
];

export const mat3Invert = (mat: Mat3): Mat3 => {
  const [t11, t12, t13] = mat3Cofactors(mat);
  const det = mat[X_OFFSET] * t11 + mat[Y_OFFSET] * t12 + mat[Z_OFFSET] * t13;
  if (det === NOTHING) {
    return mat3Identity();
  }
  const inv = WHOLE / det;
  return [
    t11 * inv,
    (mat[Z_OFFSET] * mat[COLUMN_Y_ROW_W] - mat[COLUMN_Z_ROW_X] * mat[Y_OFFSET]) * inv,
    (mat[COLUMN_Y_ROW_Y] * mat[Y_OFFSET] - mat[Z_OFFSET] * mat[COLUMN_Y_ROW_X]) * inv,
    t12 * inv,
    (mat[COLUMN_Z_ROW_X] * mat[X_OFFSET] - mat[Z_OFFSET] * mat[COLUMN_Y_ROW_Z]) * inv,
    (mat[Z_OFFSET] * mat[W_OFFSET] - mat[COLUMN_Y_ROW_Y] * mat[X_OFFSET]) * inv,
    t13 * inv,
    (mat[Y_OFFSET] * mat[COLUMN_Y_ROW_Z] - mat[COLUMN_Y_ROW_W] * mat[X_OFFSET]) * inv,
    (mat[COLUMN_Y_ROW_X] * mat[X_OFFSET] - mat[Y_OFFSET] * mat[W_OFFSET]) * inv,
  ];
};

export const mat3NormalMatrix = (mat: Mat4): Mat3 => mat3Transpose(mat3Invert(mat3FromMat4(mat)));

export const vec3ApplyMat3 = (vector: Vec3, mat: Mat3): Vec3 => ({
  x: mat[X_OFFSET] * vector.x + mat[W_OFFSET] * vector.y + mat[COLUMN_Y_ROW_Z] * vector.zz,
  y: mat[Y_OFFSET] * vector.x + mat[COLUMN_Y_ROW_X] * vector.y + mat[COLUMN_Y_ROW_W] * vector.zz,
  zz: mat[Z_OFFSET] * vector.x + mat[COLUMN_Y_ROW_Y] * vector.y + mat[COLUMN_Z_ROW_X] * vector.zz,
});

export const box3IntersectsSphere = (box: Box3, target: Sphere): boolean => {
  const cx = EffNumber.clamp(target.center.x, { minimum: box.min.x, maximum: box.max.x });
  const cy = EffNumber.clamp(target.center.y, { minimum: box.min.y, maximum: box.max.y });
  const cz = EffNumber.clamp(target.center.zz, { minimum: box.min.zz, maximum: box.max.zz });
  const dx = cx - target.center.x;
  const dy = cy - target.center.y;
  const dz = cz - target.center.zz;
  return dx * dx + dy * dy + dz * dz <= target.radius * target.radius;
};

export const box3ApplyMat4 = (box: Box3, mat: Mat4): Box3 => {
  let out = box3Empty();
  for (const px of [box.min.x, box.max.x]) {
    for (const py of [box.min.y, box.max.y]) {
      for (const pz of [box.min.zz, box.max.zz]) {
        out = box3ExpandByPoint(out, {
          x:
            mat[X_OFFSET] * px +
            mat[COLUMN_Y_ROW_X] * py +
            mat[COLUMN_Z_ROW_X] * pz +
            mat[COLUMN_W_ROW_X],
          y:
            mat[Y_OFFSET] * px +
            mat[COLUMN_Y_ROW_Y] * py +
            mat[COLUMN_Z_ROW_Y] * pz +
            mat[COLUMN_W_ROW_Y],
          zz:
            mat[Z_OFFSET] * px +
            mat[COLUMN_Y_ROW_Z] * py +
            mat[COLUMN_Z_ROW_Z] * pz +
            mat[COLUMN_W_ROW_Z],
        });
      }
    }
  }
  return out;
};

export const rayIntersectPlane = (rayVal: Ray, target: Plane): Option.Option<number> => {
  const denom = vec3Dot(target.normal, rayVal.direction);
  if (Math.abs(denom) < RAY_EPS) {
    return Option.none();
  }
  const dist = -(vec3Dot(rayVal.origin, target.normal) + target.constant) / denom;
  if (dist >= NOTHING) {
    return Option.some(dist);
  }
  return Option.none();
};

const slabRange = (
  origin: number,
  dir: number,
  bounds: readonly [number, number],
): readonly [number, number] => {
  const inv = WHOLE / dir;
  const first = (bounds[X_OFFSET] - origin) * inv;
  const second = (bounds[Y_OFFSET] - origin) * inv;
  if (inv >= NOTHING) {
    return [first, second];
  }
  return [second, first];
};

export const rayIntersectBox = (rayVal: Ray, box: Box3): Option.Option<number> => {
  const [xMin, xMax] = slabRange(rayVal.origin.x, rayVal.direction.x, [box.min.x, box.max.x]);
  const [yMin, yMax] = slabRange(rayVal.origin.y, rayVal.direction.y, [box.min.y, box.max.y]);
  const [zMin, zMax] = slabRange(rayVal.origin.zz, rayVal.direction.zz, [box.min.zz, box.max.zz]);
  const tmin = Math.max(xMin, yMin, zMin);
  const tmax = Math.min(xMax, yMax, zMax);
  if (tmin > tmax || tmax < NOTHING) {
    return Option.none();
  }
  if (tmin >= NOTHING) {
    return Option.some(tmin);
  }
  return Option.some(tmax);
};

const triDetOrientation = (
  rawDet: number,
  backfaceCulling: boolean,
): Option.Option<Readonly<{ det: number; sign: number }>> => {
  if (rawDet > NOTHING) {
    if (backfaceCulling) {
      return Option.none();
    }
    return Option.some({ det: rawDet, sign: 1 });
  }
  if (rawDet < NOTHING) {
    return Option.some({ det: -rawDet, sign: -1 });
  }
  return Option.none();
};

const rayTriCoords = (
  rayVal: Ray,
  tri: Triangle,
  orient: Readonly<{ det: number; sign: number }>,
): Readonly<{ q1: number; q2: number; qd: number }> => {
  const edge1 = vec3Sub(tri.second, tri.first);
  const edge2 = vec3Sub(tri.third, tri.first);
  const normal = vec3Cross(edge1, edge2);
  const diff = vec3Sub(rayVal.origin, tri.first);
  return {
    q1: orient.sign * vec3Dot(rayVal.direction, vec3Cross(diff, edge2)),
    q2: orient.sign * vec3Dot(rayVal.direction, vec3Cross(edge1, diff)),
    qd: -orient.sign * vec3Dot(diff, normal),
  };
};

export const rayIntersectTriangle = (
  rayVal: Ray,
  tri: Triangle,
  backfaceCulling = false,
): Option.Option<number> => {
  const normal = vec3Cross(vec3Sub(tri.second, tri.first), vec3Sub(tri.third, tri.first));
  const orient = triDetOrientation(vec3Dot(rayVal.direction, normal), backfaceCulling);
  if (Option.isNone(orient)) {
    return Option.none();
  }
  const { det } = orient.value;
  const { q1, q2, qd } = rayTriCoords(rayVal, tri, orient.value);
  if (q1 < NOTHING || q2 < NOTHING || q1 + q2 > det || qd < NOTHING) {
    return Option.none();
  }
  return Option.some(qd / det);
};

const baryDots = (
  point: Vec3,
  tri: Triangle,
): Readonly<{ d00: number; d01: number; d02: number; d11: number; d12: number }> => {
  const v0 = vec3Sub(tri.third, tri.first);
  const v1 = vec3Sub(tri.second, tri.first);
  const v2 = vec3Sub(point, tri.first);
  return {
    d00: vec3Dot(v0, v0),
    d01: vec3Dot(v0, v1),
    d02: vec3Dot(v0, v2),
    d11: vec3Dot(v1, v1),
    d12: vec3Dot(v1, v2),
  };
};

export const triangleBarycoord = (point: Vec3, tri: Triangle): Option.Option<Vec3> => {
  const dots = baryDots(point, tri);
  const denom = dots.d00 * dots.d11 - dots.d01 * dots.d01;
  if (Math.abs(denom) < RAY_EPS) {
    return Option.none();
  }
  const inv = WHOLE / denom;
  const uCoord = (dots.d11 * dots.d02 - dots.d01 * dots.d12) * inv;
  const vCoord = (dots.d00 * dots.d12 - dots.d01 * dots.d02) * inv;
  return Option.some(vec3(WHOLE - uCoord - vCoord, vCoord, uCoord));
};

export const sphericalHarmonics3Eval = (coeffs: readonly Vec3[], normal: Vec3): Vec3 => {
  const pick = (index: number): Vec3 => coeffs[index] ?? vec3();
  const terms: readonly Vec3[] = [
    vec3Scale(pick(NOTHING), SH_C0),
    vec3Scale(pick(WHOLE), SH_C1 * normal.y),
    vec3Scale(pick(VEC2_SIZE), SH_C1 * normal.zz),
    vec3Scale(pick(VEC3_SIZE), SH_C1 * normal.x),
    vec3Scale(pick(VEC4_SIZE), SH_C2 * normal.x * normal.y),
    vec3Scale(pick(BAND.yz), SH_C2 * normal.y * normal.zz),
    vec3Scale(pick(BAND.zz), SH_C3 * (SH_ZONAL_WEIGHT * normal.zz * normal.zz - STEP)),
    vec3Scale(pick(BAND.xz), SH_C2 * normal.x * normal.zz),
    vec3Scale(pick(BOX_CORNERS), SH_C4 * (normal.x * normal.x - normal.y * normal.y)),
  ];
  let acc = vec3();
  for (const term of terms) {
    acc = vec3Add(acc, term);
  }
  return acc;
};
