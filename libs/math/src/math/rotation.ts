import { HALF, ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { Number as EffNumber } from "effect";

import type { EulerOrder, Quat, Vec3 } from "#/types.ts";

import { quatBasis } from "./mat.ts";
import { vec3, vec3Cross, vec3Dot, vec3Normalize } from "./vec3.ts";

/** @hime5 effect-three.math.rotation.antiparallel-eps */
const ANTIPARALLEL_EPS = 1e-8;

/** @hime5 effect-three.math.rotation.gimbal-eps */
const GIMBAL_EPS = 1e-7;

/** @hime5 effect-three.math.rotation.euler */
export interface Euler {
  readonly x: number;
  readonly y: number;
  readonly zz: number;
  readonly order: EulerOrder;
}

/** @hime5 effect-three.math.rotation.trig */
interface EulerTrig {
  readonly c1: number;
  readonly c2: number;
  readonly c3: number;
  readonly s1: number;
  readonly s2: number;
  readonly s3: number;
}

/** @hime5 effect-three.math.rotation.basis */
type Basis = readonly [number, number, number, number, number, number, number, number, number];

export const euler = (
  x = ZERO,
  y = ZERO,
  rest: Readonly<{ zz?: number; order?: EulerOrder }> = {},
): Euler => ({ x, y, zz: rest.zz ?? ZERO, order: rest.order ?? "XYZ" });

export const quat = (
  x = ZERO,
  y = ZERO,
  rest: Readonly<{ zz?: number; ww?: number }> = {},
): Quat => ({ x, y, zz: rest.zz ?? ZERO, ww: rest.ww ?? ONE });

export const quatIdentity = (): Quat => quat(ZERO, ZERO, { zz: ZERO, ww: ONE });

export const quatLengthSq = (value: Quat): number =>
  value.x * value.x + value.y * value.y + value.zz * value.zz + value.ww * value.ww;

export const quatLength = (value: Quat): number => Math.sqrt(quatLengthSq(value));

export const quatNormalize = (value: Quat): Quat => {
  const len = quatLength(value);
  if (len === ZERO) {
    return quatIdentity();
  }
  const inv = ONE / len;
  return { x: value.x * inv, y: value.y * inv, zz: value.zz * inv, ww: value.ww * inv };
};

export const quatConjugate = (value: Quat): Quat => ({
  x: -value.x,
  y: -value.y,
  zz: -value.zz,
  ww: value.ww,
});

export const quatInvert = (value: Quat): Quat => {
  const lenSq = quatLengthSq(value);
  if (lenSq === ZERO) {
    return quatIdentity();
  }
  const inv = ONE / lenSq;
  return { x: -value.x * inv, y: -value.y * inv, zz: -value.zz * inv, ww: value.ww * inv };
};

export const quatEquals = (first: Quat, second: Quat): boolean =>
  first.x === second.x && first.y === second.y && first.zz === second.zz && first.ww === second.ww;

export const quatDot = (first: Quat, second: Quat): number =>
  first.x * second.x + first.y * second.y + first.zz * second.zz + first.ww * second.ww;

export const quatMultiply = (first: Quat, second: Quat): Quat => ({
  x: first.x * second.ww + first.ww * second.x + first.y * second.zz - first.zz * second.y,
  y: first.y * second.ww + first.ww * second.y + first.zz * second.x - first.x * second.zz,
  zz: first.zz * second.ww + first.ww * second.zz + first.x * second.y - first.y * second.x,
  ww: first.ww * second.ww - first.x * second.x - first.y * second.y - first.zz * second.zz,
});

export const quatPremultiply = (first: Quat, second: Quat): Quat => quatMultiply(second, first);

export const quatFromArray = (source: readonly number[] | Float32Array, offset = ZERO): Quat => ({
  x: source[offset] ?? ZERO,
  y: source[offset + ONE] ?? ZERO,
  zz: source[offset + TWO] ?? ZERO,
  ww: source[offset + THREE] ?? ONE,
});

export const quatFromAxisAngle = (axis: Vec3, angle: number): Quat => {
  const halfAngle = angle * HALF;
  const sinHalf = Math.sin(halfAngle);
  const unit = vec3Normalize(axis);
  return {
    x: unit.x * sinHalf,
    y: unit.y * sinHalf,
    zz: unit.zz * sinHalf,
    ww: Math.cos(halfAngle),
  };
};

const eulerSigns = (order: EulerOrder): readonly [number, number, number, number] => {
  switch (order) {
    case "XYZ": {
      return [ONE, -ONE, ONE, -ONE];
    }
    case "YXZ": {
      return [ONE, -ONE, -ONE, ONE];
    }
    case "ZXY": {
      return [-ONE, ONE, ONE, -ONE];
    }
    case "ZYX": {
      return [-ONE, ONE, -ONE, ONE];
    }
    case "YZX": {
      return [ONE, ONE, -ONE, -ONE];
    }
    case "XZY": {
      return [-ONE, -ONE, ONE, ONE];
    }
    default: {
      return [-ONE, -ONE, ONE, ONE];
    }
  }
};

const eulerQuatForOrder = (order: EulerOrder, trig: EulerTrig): Quat => {
  const { c1, c2, c3, s1, s2, s3 } = trig;
  const [sx, sy, sz, sw] = eulerSigns(order);
  return {
    x: s1 * c2 * c3 + sx * c1 * s2 * s3,
    y: c1 * s2 * c3 + sy * s1 * c2 * s3,
    zz: c1 * c2 * s3 + sz * s1 * s2 * c3,
    ww: c1 * c2 * c3 + sw * s1 * s2 * s3,
  };
};

export const quatFromEuler = (angles: Euler): Quat =>
  eulerQuatForOrder(angles.order, {
    c1: Math.cos(angles.x * HALF),
    c2: Math.cos(angles.y * HALF),
    c3: Math.cos(angles.zz * HALF),
    s1: Math.sin(angles.x * HALF),
    s2: Math.sin(angles.y * HALF),
    s3: Math.sin(angles.zz * HALF),
  });

export const quatFromUnitVectors = (from: Vec3, to: Vec3): Quat => {
  const unitFrom = vec3Normalize(from);
  const unitTo = vec3Normalize(to);
  const dotVal = vec3Dot(unitFrom, unitTo) + ONE;
  if (dotVal < ANTIPARALLEL_EPS) {
    if (Math.abs(unitFrom.x) > Math.abs(unitFrom.zz)) {
      return quatNormalize({ x: -unitFrom.y, y: unitFrom.x, zz: ZERO, ww: ZERO });
    }
    return quatNormalize({ x: ZERO, y: -unitFrom.zz, zz: unitFrom.y, ww: ZERO });
  }
  const cross = vec3Cross(unitFrom, unitTo);
  return quatNormalize({ x: cross.x, y: cross.y, zz: cross.zz, ww: dotVal });
};

const alignQuatPair = (start: Quat, end: Quat): Readonly<{ target: Quat; cosHalf: number }> => {
  const dotVal = quatDot(start, end);
  if (dotVal < ZERO) {
    return {
      target: { x: -end.x, y: -end.y, zz: -end.zz, ww: -end.ww },
      cosHalf: -dotVal,
    };
  }
  return { target: end, cosHalf: dotVal };
};

const slerpBlend = (
  start: Quat,
  target: Quat,
  mix: Readonly<{ cosHalf: number; alpha: number }>,
): Quat => {
  const { cosHalf, alpha } = mix;
  const sqrSin = ONE - cosHalf * cosHalf;
  if (sqrSin <= Number.EPSILON) {
    const scale = ONE - alpha;
    return quatNormalize({
      x: scale * start.x + alpha * target.x,
      y: scale * start.y + alpha * target.y,
      zz: scale * start.zz + alpha * target.zz,
      ww: scale * start.ww + alpha * target.ww,
    });
  }
  const sinHalf = Math.sqrt(sqrSin);
  const halfTheta = Math.atan2(sinHalf, cosHalf);
  const ratioA = Math.sin((ONE - alpha) * halfTheta) / sinHalf;
  const ratioB = Math.sin(alpha * halfTheta) / sinHalf;
  return {
    x: start.x * ratioA + target.x * ratioB,
    y: start.y * ratioA + target.y * ratioB,
    zz: start.zz * ratioA + target.zz * ratioB,
    ww: start.ww * ratioA + target.ww * ratioB,
  };
};

export const quatSlerp = (start: Quat, end: Quat, alpha: number): Quat => {
  if (alpha === ZERO) {
    return start;
  }
  if (alpha === ONE) {
    return end;
  }
  const { target, cosHalf } = alignQuatPair(start, end);
  if (cosHalf >= ONE) {
    return start;
  }
  return slerpBlend(start, target, { cosHalf, alpha });
};

export const vec3ApplyQuat = (vector: Vec3, rotation: Quat): Vec3 => {
  const tx = TWO * (rotation.y * vector.zz - rotation.zz * vector.y);
  const ty = TWO * (rotation.zz * vector.x - rotation.x * vector.zz);
  const tz = TWO * (rotation.x * vector.y - rotation.y * vector.x);
  return vec3(
    vector.x + rotation.ww * tx + rotation.y * tz - rotation.zz * ty,
    vector.y + rotation.ww * ty + rotation.zz * tx - rotation.x * tz,
    vector.zz + rotation.ww * tz + rotation.x * ty - rotation.y * tx,
  );
};

const clampUnit = (value: number): number =>
  EffNumber.clamp(value, { minimum: -ONE, maximum: ONE });

const eulerXyz = (basis: Basis, limit: number): Euler => {
  const [m11, m12, m13, , m22, m23, , m32, m33] = basis;
  const yAngle = Math.asin(clampUnit(m13));
  if (Math.abs(m13) < limit) {
    return { x: Math.atan2(-m23, m33), y: yAngle, zz: Math.atan2(-m12, m11), order: "XYZ" };
  }
  return { x: Math.atan2(m32, m22), y: yAngle, zz: ZERO, order: "XYZ" };
};

const eulerYxz = (basis: Basis, limit: number): Euler => {
  const [m11, , m13, m21, m22, m23, m31, , m33] = basis;
  const xAngle = Math.asin(-clampUnit(m23));
  if (Math.abs(m23) < limit) {
    return { x: xAngle, y: Math.atan2(m13, m33), zz: Math.atan2(m21, m22), order: "YXZ" };
  }
  return { x: xAngle, y: Math.atan2(-m31, m11), zz: ZERO, order: "YXZ" };
};

const eulerZxy = (basis: Basis, limit: number): Euler => {
  const [m11, m12, , m21, m22, , m31, m32, m33] = basis;
  const xAngle = Math.asin(clampUnit(m32));
  if (Math.abs(m32) < limit) {
    return { x: xAngle, y: Math.atan2(-m31, m33), zz: Math.atan2(-m12, m22), order: "ZXY" };
  }
  return { x: xAngle, y: ZERO, zz: Math.atan2(m21, m11), order: "ZXY" };
};

const eulerZyx = (basis: Basis, limit: number): Euler => {
  const [m11, m12, , m21, m22, , m31, m32, m33] = basis;
  const yAngle = Math.asin(-clampUnit(m31));
  if (Math.abs(m31) < limit) {
    return { x: Math.atan2(m32, m33), y: yAngle, zz: Math.atan2(m21, m11), order: "ZYX" };
  }
  return { x: ZERO, y: yAngle, zz: Math.atan2(-m12, m22), order: "ZYX" };
};

const eulerYzx = (basis: Basis, limit: number): Euler => {
  const [m11, , m13, m21, m22, m23, m31, , m33] = basis;
  const zAngle = Math.asin(clampUnit(m21));
  if (Math.abs(m21) < limit) {
    return { x: Math.atan2(-m23, m22), y: Math.atan2(-m31, m11), zz: zAngle, order: "YZX" };
  }
  return { x: ZERO, y: Math.atan2(m13, m33), zz: zAngle, order: "YZX" };
};

const eulerXzy = (basis: Basis, limit: number): Euler => {
  const [m11, m12, m13, , m22, m23, , m32, m33] = basis;
  const zAngle = Math.asin(-clampUnit(m12));
  if (Math.abs(m12) < limit) {
    return { x: Math.atan2(m32, m22), y: Math.atan2(m13, m11), zz: zAngle, order: "XZY" };
  }
  return { x: Math.atan2(-m23, m33), y: ZERO, zz: zAngle, order: "XZY" };
};

export const eulerFromQuat = (rotation: Quat, order: EulerOrder = "XYZ"): Euler => {
  const basis = quatBasis(rotation);
  const limit = ONE - GIMBAL_EPS;
  switch (order) {
    case "XYZ": {
      return eulerXyz(basis, limit);
    }
    case "YXZ": {
      return eulerYxz(basis, limit);
    }
    case "ZXY": {
      return eulerZxy(basis, limit);
    }
    case "ZYX": {
      return eulerZyx(basis, limit);
    }
    case "YZX": {
      return eulerYzx(basis, limit);
    }
    case "XZY": {
      return eulerXzy(basis, limit);
    }
    default: {
      return eulerXzy(basis, limit);
    }
  }
};
