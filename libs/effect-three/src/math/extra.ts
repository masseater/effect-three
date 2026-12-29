import { Number as EffNumber, Option } from "effect";

import {
  EIGHT,
  ELEVEN,
  FIFTEEN,
  FIVE,
  FOUR,
  FOURTEEN,
  HALF,
  NEG_ONE,
  NINE,
  ONE,
  QUARTER,
  SEVEN,
  SIX,
  TEN,
  THIRTEEN,
  THREE,
  TWELVE,
  TWO,
  ZERO,
} from "#/numbers/index.ts";
import type { Box3, Mat3, Mat4, Plane, Quat, Sphere, Vec3 } from "#/types/index.ts";

import type { Ray, Triangle } from "./bounds.ts";
import { box3Empty, box3ExpandByPoint } from "./bounds.ts";
import { mat3Identity, mat4Determinant } from "./mat.ts";
import { vec3, vec3Add, vec3Cross, vec3Dot, vec3Length, vec3Scale, vec3Sub } from "./vec3.ts";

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
  m11: mat[ZERO],
  m12: mat[FOUR],
  m13: mat[EIGHT],
  m21: mat[ONE],
  m22: mat[FIVE],
  m23: mat[NINE],
  m31: mat[TWO],
  m32: mat[SIX],
  m33: mat[TEN],
});

const quatFromMajorDiag = (mat: Mat4): Quat => {
  const { m11, m12, m13, m21, m22, m23, m31, m32, m33 } = readUpper3(mat);
  if (m11 > m22 && m11 > m33) {
    const scale = TWO * Math.sqrt(ONE + m11 - m22 - m33);
    return {
      x: QUARTER * scale,
      y: (m12 + m21) / scale,
      zz: (m13 + m31) / scale,
      ww: (m32 - m23) / scale,
    };
  }
  if (m22 > m33) {
    const scale = TWO * Math.sqrt(ONE + m22 - m11 - m33);
    return {
      x: (m12 + m21) / scale,
      y: QUARTER * scale,
      zz: (m23 + m32) / scale,
      ww: (m13 - m31) / scale,
    };
  }
  const scale = TWO * Math.sqrt(ONE + m33 - m11 - m22);
  return {
    x: (m13 + m31) / scale,
    y: (m23 + m32) / scale,
    zz: QUARTER * scale,
    ww: (m21 - m12) / scale,
  };
};

export const quatFromRotationMatrix = (mat: Mat4): Quat => {
  const trace = mat[ZERO] + mat[FIVE] + mat[TEN];
  if (trace > ZERO) {
    const scale = HALF / Math.sqrt(trace + ONE);
    return {
      x: (mat[SIX] - mat[NINE]) * scale,
      y: (mat[EIGHT] - mat[TWO]) * scale,
      zz: (mat[ONE] - mat[FOUR]) * scale,
      ww: QUARTER / scale,
    };
  }
  return quatFromMajorDiag(mat);
};

export const mat4Transpose = (mat: Mat4): Mat4 => [
  mat[ZERO],
  mat[FOUR],
  mat[EIGHT],
  mat[TWELVE],
  mat[ONE],
  mat[FIVE],
  mat[NINE],
  mat[THIRTEEN],
  mat[TWO],
  mat[SIX],
  mat[TEN],
  mat[FOURTEEN],
  mat[THREE],
  mat[SEVEN],
  mat[ELEVEN],
  mat[FIFTEEN],
];

const safeInverse = (value: number): number => {
  if (value === ZERO) {
    return ZERO;
  }
  return ONE / value;
};

export const mat4Decompose = (
  mat: Mat4,
): Readonly<{ position: Vec3; quaternion: Quat; scale: Vec3 }> => {
  let sx = vec3Length(vec3(mat[ZERO], mat[ONE], mat[TWO]));
  const sy = vec3Length(vec3(mat[FOUR], mat[FIVE], mat[SIX]));
  const sz = vec3Length(vec3(mat[EIGHT], mat[NINE], mat[TEN]));
  if (mat4Determinant(mat) < ZERO) {
    sx = -sx;
  }
  const invX = safeInverse(sx);
  const invY = safeInverse(sy);
  const invZ = safeInverse(sz);
  const rotMat: Mat4 = [
    mat[ZERO] * invX,
    mat[ONE] * invX,
    mat[TWO] * invX,
    ZERO,
    mat[FOUR] * invY,
    mat[FIVE] * invY,
    mat[SIX] * invY,
    ZERO,
    mat[EIGHT] * invZ,
    mat[NINE] * invZ,
    mat[TEN] * invZ,
    ZERO,
    ZERO,
    ZERO,
    ZERO,
    ONE,
  ];
  return {
    position: vec3(mat[TWELVE], mat[THIRTEEN], mat[FOURTEEN]),
    quaternion: quatFromRotationMatrix(rotMat),
    scale: vec3(sx, sy, sz),
  };
};

export const mat3FromMat4 = (mat: Mat4): Mat3 => [
  mat[ZERO],
  mat[ONE],
  mat[TWO],
  mat[FOUR],
  mat[FIVE],
  mat[SIX],
  mat[EIGHT],
  mat[NINE],
  mat[TEN],
];

export const mat3Determinant = (mat: Mat3): number =>
  mat[ZERO] * mat[FOUR] * mat[EIGHT] -
  mat[ZERO] * mat[FIVE] * mat[SEVEN] -
  mat[ONE] * mat[THREE] * mat[EIGHT] +
  mat[ONE] * mat[FIVE] * mat[SIX] +
  mat[TWO] * mat[THREE] * mat[SEVEN] -
  mat[TWO] * mat[FOUR] * mat[SIX];

export const mat3Transpose = (mat: Mat3): Mat3 => [
  mat[ZERO],
  mat[THREE],
  mat[SIX],
  mat[ONE],
  mat[FOUR],
  mat[SEVEN],
  mat[TWO],
  mat[FIVE],
  mat[EIGHT],
];

const mat3Cofactors = (mat: Mat3): readonly [number, number, number] => [
  mat[EIGHT] * mat[FOUR] - mat[SEVEN] * mat[FIVE],
  mat[SEVEN] * mat[TWO] - mat[EIGHT] * mat[ONE],
  mat[FIVE] * mat[ONE] - mat[FOUR] * mat[TWO],
];

export const mat3Invert = (mat: Mat3): Mat3 => {
  const [t11, t12, t13] = mat3Cofactors(mat);
  const det = mat[ZERO] * t11 + mat[ONE] * t12 + mat[TWO] * t13;
  if (det === ZERO) {
    return mat3Identity();
  }
  const inv = ONE / det;
  return [
    t11 * inv,
    (mat[TWO] * mat[SEVEN] - mat[EIGHT] * mat[ONE]) * inv,
    (mat[SEVEN] * mat[ONE] - mat[TWO] * mat[FOUR]) * inv,
    t12 * inv,
    (mat[EIGHT] * mat[ZERO] - mat[TWO] * mat[SIX]) * inv,
    (mat[TWO] * mat[THREE] - mat[SEVEN] * mat[ZERO]) * inv,
    t13 * inv,
    (mat[ONE] * mat[SIX] - mat[SEVEN] * mat[ZERO]) * inv,
    (mat[FOUR] * mat[ZERO] - mat[ONE] * mat[THREE]) * inv,
  ];
};

export const mat3NormalMatrix = (mat: Mat4): Mat3 => mat3Transpose(mat3Invert(mat3FromMat4(mat)));

export const vec3ApplyMat3 = (vector: Vec3, mat: Mat3): Vec3 => ({
  x: mat[ZERO] * vector.x + mat[THREE] * vector.y + mat[SIX] * vector.zz,
  y: mat[ONE] * vector.x + mat[FOUR] * vector.y + mat[SEVEN] * vector.zz,
  zz: mat[TWO] * vector.x + mat[FIVE] * vector.y + mat[EIGHT] * vector.zz,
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
          x: mat[ZERO] * px + mat[FOUR] * py + mat[EIGHT] * pz + mat[TWELVE],
          y: mat[ONE] * px + mat[FIVE] * py + mat[NINE] * pz + mat[THIRTEEN],
          zz: mat[TWO] * px + mat[SIX] * py + mat[TEN] * pz + mat[FOURTEEN],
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
  if (dist >= ZERO) {
    return Option.some(dist);
  }
  return Option.none();
};

const slabRange = (
  origin: number,
  dir: number,
  bounds: readonly [number, number],
): readonly [number, number] => {
  const inv = ONE / dir;
  const first = (bounds[ZERO] - origin) * inv;
  const second = (bounds[ONE] - origin) * inv;
  if (inv >= ZERO) {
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
  if (tmin > tmax || tmax < ZERO) {
    return Option.none();
  }
  if (tmin >= ZERO) {
    return Option.some(tmin);
  }
  return Option.some(tmax);
};

const triDetOrientation = (
  rawDet: number,
  backfaceCulling: boolean,
): Option.Option<Readonly<{ det: number; sign: number }>> => {
  if (rawDet > ZERO) {
    if (backfaceCulling) {
      return Option.none();
    }
    return Option.some({ det: rawDet, sign: ONE });
  }
  if (rawDet < ZERO) {
    return Option.some({ det: -rawDet, sign: NEG_ONE });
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
  if (q1 < ZERO || q2 < ZERO || q1 + q2 > det || qd < ZERO) {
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
  const inv = ONE / denom;
  const uCoord = (dots.d11 * dots.d02 - dots.d01 * dots.d12) * inv;
  const vCoord = (dots.d00 * dots.d12 - dots.d01 * dots.d02) * inv;
  return Option.some(vec3(ONE - uCoord - vCoord, vCoord, uCoord));
};

export const sphericalHarmonics3Eval = (coeffs: readonly Vec3[], normal: Vec3): Vec3 => {
  const pick = (index: number): Vec3 => coeffs[index] ?? vec3();
  const terms: readonly Vec3[] = [
    vec3Scale(pick(ZERO), SH_C0),
    vec3Scale(pick(ONE), -SH_C1 * normal.y),
    vec3Scale(pick(TWO), SH_C1 * normal.zz),
    vec3Scale(pick(THREE), -SH_C1 * normal.x),
    vec3Scale(pick(FOUR), SH_C2 * normal.x * normal.y),
    vec3Scale(pick(FIVE), -SH_C2 * normal.y * normal.zz),
    vec3Scale(pick(SIX), SH_C3 * (THREE * normal.zz * normal.zz - ONE)),
    vec3Scale(pick(SEVEN), -SH_C2 * normal.x * normal.zz),
    vec3Scale(pick(EIGHT), SH_C4 * (normal.x * normal.x - normal.y * normal.y)),
  ];
  let acc = vec3();
  for (const term of terms) {
    acc = vec3Add(acc, term);
  }
  return acc;
};
