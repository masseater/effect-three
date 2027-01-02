import {
  MIDPOINT,
  NOTHING,
  TWICE,
  WHOLE,
  W_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Number as EffNumber } from "effect";

import type { Vec3 } from "#/types.ts";

import type { EulerOrder, Quat } from "./contract.ts";
import { quatBasis } from "./mat.ts";
import { vec3, vec3Cross, vec3Dot, vec3Normalize } from "./vec3.ts";

/** @hime5 effect-three.math.rotation.nearly-aligned */
const NEARLY_ALIGNED = 0.9995;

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
  x = NOTHING,
  y = NOTHING,
  rest: Readonly<{ zz?: number; order?: EulerOrder }> = {},
): Euler => ({ x, y, zz: rest.zz ?? NOTHING, order: rest.order ?? "XYZ" });

export const quat = (
  x = NOTHING,
  y = NOTHING,
  rest: Readonly<{ zz?: number; ww?: number }> = {},
): Quat => ({ x, y, zz: rest.zz ?? NOTHING, ww: rest.ww ?? WHOLE });

export const quatIdentity = (): Quat => quat(NOTHING, NOTHING, { zz: 0, ww: 1 });

export const quatLengthSq = (value: Quat): number =>
  value.x * value.x + value.y * value.y + value.zz * value.zz + value.ww * value.ww;

export const quatLength = (value: Quat): number => Math.sqrt(quatLengthSq(value));

export const quatNormalize = (value: Quat): Quat => {
  const len = quatLength(value);
  if (len === NOTHING) {
    return quatIdentity();
  }
  const inv = WHOLE / len;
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
  if (lenSq === NOTHING) {
    return quatIdentity();
  }
  const inv = WHOLE / lenSq;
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

export const quatFromArray = (
  source: readonly number[] | Float32Array,
  offset = NOTHING,
): Quat => ({
  x: source[offset] ?? NOTHING,
  y: source[offset + Y_OFFSET] ?? NOTHING,
  zz: source[offset + Z_OFFSET] ?? NOTHING,
  ww: source[offset + W_OFFSET] ?? WHOLE,
});

export const quatFromAxisAngle = (axis: Vec3, angle: number): Quat => {
  const halfAngle = angle * MIDPOINT;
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
      return [WHOLE, -WHOLE, WHOLE, -WHOLE];
    }
    case "YXZ": {
      return [WHOLE, -WHOLE, -WHOLE, WHOLE];
    }
    case "ZXY": {
      return [-WHOLE, WHOLE, WHOLE, -WHOLE];
    }
    case "ZYX": {
      return [-WHOLE, WHOLE, -WHOLE, WHOLE];
    }
    case "YZX": {
      return [WHOLE, WHOLE, -WHOLE, -WHOLE];
    }
    case "XZY": {
      return [-WHOLE, -WHOLE, WHOLE, WHOLE];
    }
    default: {
      return [-WHOLE, -WHOLE, WHOLE, WHOLE];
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
    c1: Math.cos(angles.x * MIDPOINT),
    c2: Math.cos(angles.y * MIDPOINT),
    c3: Math.cos(angles.zz * MIDPOINT),
    s1: Math.sin(angles.x * MIDPOINT),
    s2: Math.sin(angles.y * MIDPOINT),
    s3: Math.sin(angles.zz * MIDPOINT),
  });

export const quatFromUnitVectors = (from: Vec3, to: Vec3): Quat => {
  const unitFrom = vec3Normalize(from);
  const unitTo = vec3Normalize(to);
  const dotVal = vec3Dot(unitFrom, unitTo) + WHOLE;
  if (dotVal < ANTIPARALLEL_EPS) {
    if (Math.abs(unitFrom.x) > Math.abs(unitFrom.zz)) {
      return quatNormalize({ x: -unitFrom.y, y: unitFrom.x, zz: 0, ww: 0 });
    }
    return quatNormalize({ x: 0, y: -unitFrom.zz, zz: unitFrom.y, ww: 0 });
  }
  const cross = vec3Cross(unitFrom, unitTo);
  return quatNormalize({ x: cross.x, y: cross.y, zz: cross.zz, ww: dotVal });
};

const alignQuatPair = (start: Quat, end: Quat): Readonly<{ target: Quat; cosHalf: number }> => {
  const dotVal = quatDot(start, end);
  if (dotVal < NOTHING) {
    return {
      target: { x: -end.x, y: -end.y, zz: -end.zz, ww: -end.ww },
      cosHalf: -dotVal,
    };
  }
  return { target: end, cosHalf: dotVal };
};

const mixQuats = (
  start: Quat,
  end: Quat,
  weights: Readonly<{ start: number; end: number }>,
): Quat => ({
  x: start.x * weights.start + end.x * weights.end,
  y: start.y * weights.start + end.y * weights.end,
  zz: start.zz * weights.start + end.zz * weights.end,
  ww: start.ww * weights.start + end.ww * weights.end,
});

export const quatSlerp = (start: Quat, end: Quat, alpha: number): Quat => {
  const { target, cosHalf } = alignQuatPair(start, end);
  if (cosHalf >= NEARLY_ALIGNED) {
    return quatNormalize(mixQuats(start, target, { start: WHOLE - alpha, end: alpha }));
  }
  const angle = Math.acos(cosHalf);
  const sine = Math.sin(angle);
  return mixQuats(start, target, {
    start: Math.sin((WHOLE - alpha) * angle) / sine,
    end: Math.sin(alpha * angle) / sine,
  });
};

export const vec3ApplyQuat = (vector: Vec3, rotation: Quat): Vec3 => {
  const tx = TWICE * (rotation.y * vector.zz - rotation.zz * vector.y);
  const ty = TWICE * (rotation.zz * vector.x - rotation.x * vector.zz);
  const tz = TWICE * (rotation.x * vector.y - rotation.y * vector.x);
  return vec3(
    vector.x + rotation.ww * tx + rotation.y * tz - rotation.zz * ty,
    vector.y + rotation.ww * ty + rotation.zz * tx - rotation.x * tz,
    vector.zz + rotation.ww * tz + rotation.x * ty - rotation.y * tx,
  );
};

const clampUnit = (value: number): number =>
  EffNumber.clamp(value, { minimum: -WHOLE, maximum: 1 });

const eulerXyz = (basis: Basis, limit: number): Euler => {
  const [m11, m12, m13, , m22, m23, , m32, m33] = basis;
  const yAngle = Math.asin(clampUnit(m13));
  if (Math.abs(m13) < limit) {
    return { x: Math.atan2(-m23, m33), y: yAngle, zz: Math.atan2(-m12, m11), order: "XYZ" };
  }
  return { x: Math.atan2(m32, m22), y: yAngle, zz: 0, order: "XYZ" };
};

const eulerYxz = (basis: Basis, limit: number): Euler => {
  const [m11, , m13, m21, m22, m23, m31, , m33] = basis;
  const xAngle = Math.asin(-clampUnit(m23));
  if (Math.abs(m23) < limit) {
    return { x: xAngle, y: Math.atan2(m13, m33), zz: Math.atan2(m21, m22), order: "YXZ" };
  }
  return { x: xAngle, y: Math.atan2(-m31, m11), zz: 0, order: "YXZ" };
};

const eulerZxy = (basis: Basis, limit: number): Euler => {
  const [m11, m12, , m21, m22, , m31, m32, m33] = basis;
  const xAngle = Math.asin(clampUnit(m32));
  if (Math.abs(m32) < limit) {
    return { x: xAngle, y: Math.atan2(-m31, m33), zz: Math.atan2(-m12, m22), order: "ZXY" };
  }
  return { x: xAngle, y: 0, zz: Math.atan2(m21, m11), order: "ZXY" };
};

const eulerZyx = (basis: Basis, limit: number): Euler => {
  const [m11, m12, , m21, m22, , m31, m32, m33] = basis;
  const yAngle = Math.asin(-clampUnit(m31));
  if (Math.abs(m31) < limit) {
    return { x: Math.atan2(m32, m33), y: yAngle, zz: Math.atan2(m21, m11), order: "ZYX" };
  }
  return { x: 0, y: yAngle, zz: Math.atan2(-m12, m22), order: "ZYX" };
};

const eulerYzx = (basis: Basis, limit: number): Euler => {
  const [m11, , m13, m21, m22, m23, m31, , m33] = basis;
  const zAngle = Math.asin(clampUnit(m21));
  if (Math.abs(m21) < limit) {
    return { x: Math.atan2(-m23, m22), y: Math.atan2(-m31, m11), zz: zAngle, order: "YZX" };
  }
  return { x: 0, y: Math.atan2(m13, m33), zz: zAngle, order: "YZX" };
};

const eulerXzy = (basis: Basis, limit: number): Euler => {
  const [m11, m12, m13, , m22, m23, , m32, m33] = basis;
  const zAngle = Math.asin(-clampUnit(m12));
  if (Math.abs(m12) < limit) {
    return { x: Math.atan2(m32, m22), y: Math.atan2(m13, m11), zz: zAngle, order: "XZY" };
  }
  return { x: Math.atan2(-m23, m33), y: 0, zz: zAngle, order: "XZY" };
};

export const eulerFromQuat = (rotation: Quat, order: EulerOrder = "XYZ"): Euler => {
  const basis = quatBasis(rotation);
  const limit = WHOLE - GIMBAL_EPS;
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
