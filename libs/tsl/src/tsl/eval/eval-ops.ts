import {
  DEG_TO_RAD,
  MIDPOINT,
  NOTHING,
  PAIR_SIZE,
  RAD_TO_DEG,
  SQUARED,
  STEP,
  TWICE,
  VEC2_SIZE,
  VEC3_SIZE,
  VEC4_SIZE,
  WHOLE,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Number as EffNumber, Option } from "effect";

import type { TslBinaryOp, TslTernaryOp, TslUnaryOp } from "#/tsl/ast.ts";
import type { TslTypeTag } from "#/tsl/contract.ts";
import { isSignedIntTag, isUnsignedIntTag } from "#/tsl/shared.ts";

import {
  evalBitAnd32,
  evalBitOr32,
  evalBitXor32,
  evalShl32,
  evalShr32,
  evalUint32Add,
  evalUint32Div,
  evalUint32Mod,
  evalUint32Mul,
  evalUint32Sub,
} from "./eval-bits.ts";

export const componentAt = (vec: readonly number[], index: number): number => vec[index] ?? NOTHING;

const laneCount = (left: readonly number[], right: readonly number[]): number =>
  Math.max(left.length, right.length);

const broadcastAt = (vec: readonly number[], index: number): number =>
  vec[index] ?? vec[X_OFFSET] ?? NOTHING;

const safeDiv = (num: number, den: number): number => {
  if (den === NOTHING) {
    return NOTHING;
  }
  return num / den;
};

const safeMod = (num: number, den: number): number => {
  if (den === NOTHING) {
    return NOTHING;
  }
  return num - den * Math.floor(num / den);
};

const safeLog2 = (val: number): number => {
  if (val <= NOTHING) {
    return NOTHING;
  }
  return Math.log2(val);
};

/** @hime5 effect-three.tsl.eval-ops.scalar-binary-ops */
const SCALAR_BINARY_OPS: Readonly<Record<TslBinaryOp, (aVal: number, bVal: number) => number>> = {
  add: (aVal, bVal) => aVal + bVal,
  sub: (aVal, bVal) => aVal - bVal,
  mul: (aVal, bVal) => aVal * bVal,
  div: safeDiv,
  mod: safeMod,
  pow: (aVal, bVal) => aVal ** bVal,
  min: Math.min,
  max: Math.max,
  dot: (aVal, bVal) => aVal * bVal,
  cross: () => NOTHING,
  step: (edge, val) => Number(val >= edge),
  atan2: Math.atan2,
  reflect: () => NOTHING,
  distance: (aVal, bVal) => Math.abs(aVal - bVal),
  eq: (aVal, bVal) => Number(aVal === bVal),
  neq: (aVal, bVal) => Number(aVal !== bVal),
  lt: (aVal, bVal) => Number(aVal < bVal),
  lte: (aVal, bVal) => Number(aVal <= bVal),
  gt: (aVal, bVal) => Number(aVal > bVal),
  gte: (aVal, bVal) => Number(aVal >= bVal),
  and: (aVal, bVal) => Number(aVal !== NOTHING && bVal !== NOTHING),
  or: (aVal, bVal) => Number(aVal !== NOTHING || bVal !== NOTHING),
  bitAnd: (aVal, bVal) => evalBitAnd32(aVal, bVal, true),
  bitOr: (aVal, bVal) => evalBitOr32(aVal, bVal, true),
  bitXor: (aVal, bVal) => evalBitXor32(aVal, bVal, true),
  shr: (aVal, bVal) => evalShr32(aVal, bVal, true),
  shl: (aVal, bVal) => evalShl32(aVal, bVal, true),
};

const evalDot = (left: readonly number[], right: readonly number[]): readonly number[] => {
  let total = 0;
  const count = laneCount(left, right);
  for (let idx = 0; idx < count; idx += STEP) {
    total += broadcastAt(left, idx) * broadcastAt(right, idx);
  }
  return [total];
};

const evalDistance = (left: readonly number[], right: readonly number[]): readonly number[] => {
  let sumSq = 0;
  const count = laneCount(left, right);
  for (let idx = 0; idx < count; idx += STEP) {
    const diff = broadcastAt(left, idx) - broadcastAt(right, idx);
    sumSq += diff * diff;
  }
  return [Math.sqrt(sumSq)];
};

const evalCross = (left: readonly number[], right: readonly number[]): readonly number[] => {
  const ax = componentAt(left, X_OFFSET);
  const ay = componentAt(left, Y_OFFSET);
  const az = componentAt(left, Z_OFFSET);
  const bx = componentAt(right, X_OFFSET);
  const by = componentAt(right, Y_OFFSET);
  const bz = componentAt(right, Z_OFFSET);
  return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
};

const evalReflect = (incident: readonly number[], normal: readonly number[]): readonly number[] => {
  const scale = TWICE * (evalDot(normal, incident)[X_OFFSET] ?? NOTHING);
  const count = laneCount(incident, normal);
  const out: number[] = [];
  for (let idx = 0; idx < count; idx += STEP) {
    out.push(broadcastAt(incident, idx) - scale * broadcastAt(normal, idx));
  }
  return out;
};

const evalMatMulVec = (
  mat: readonly number[],
  vec: readonly number[],
  dim: number,
): readonly number[] => {
  const out: number[] = [];
  for (let row = 0; row < dim; row += STEP) {
    let acc = 0;
    for (let col = 0; col < dim; col += STEP) {
      acc += componentAt(mat, col * dim + row) * componentAt(vec, col);
    }
    out.push(acc);
  }
  return out;
};

const evalMatMulMat = (
  left: readonly number[],
  right: readonly number[],
  dim: number,
): readonly number[] => {
  const out: number[] = [];
  for (let col = 0; col < dim; col += STEP) {
    for (let row = 0; row < dim; row += STEP) {
      let acc = 0;
      for (let kk = 0; kk < dim; kk += STEP) {
        acc += componentAt(left, kk * dim + row) * componentAt(right, col * dim + kk);
      }
      out.push(acc);
    }
  }
  return out;
};

const evalMatMulIfApplicable = (
  left: readonly number[],
  right: readonly number[],
  tags: Readonly<{ left: TslTypeTag; right: TslTypeTag }>,
): Option.Option<readonly number[]> => {
  if (tags.left === "mat4" && tags.right === "vec4") {
    return Option.some(evalMatMulVec(left, right, VEC4_SIZE));
  }
  if (tags.left === "mat3" && tags.right === "vec3") {
    return Option.some(evalMatMulVec(left, right, VEC3_SIZE));
  }
  if (tags.left === "mat4" && tags.right === "mat4") {
    return Option.some(evalMatMulMat(left, right, VEC4_SIZE));
  }
  if (tags.left === "mat3" && tags.right === "mat3") {
    return Option.some(evalMatMulMat(left, right, VEC3_SIZE));
  }
  return Option.none();
};

const evalSpecialBinary = (
  kind: TslBinaryOp,
  left: readonly number[],
  right: readonly number[],
): Option.Option<readonly number[]> => {
  if (kind === "dot") {
    return Option.some(evalDot(left, right));
  }
  if (kind === "cross") {
    return Option.some(evalCross(left, right));
  }
  if (kind === "reflect") {
    return Option.some(evalReflect(left, right));
  }
  if (kind === "distance") {
    return Option.some(evalDistance(left, right));
  }
  return Option.none();
};

/** @hime5 effect-three.tsl.eval-ops.uint-binary-ops */
const UINT_BINARY_OPS: Readonly<
  Partial<Record<TslBinaryOp, (aVal: number, bVal: number) => number>>
> = {
  add: evalUint32Add,
  sub: evalUint32Sub,
  mul: evalUint32Mul,
  div: evalUint32Div,
  mod: evalUint32Mod,
  bitAnd: (aVal, bVal) => evalBitAnd32(aVal, bVal, false),
  bitOr: (aVal, bVal) => evalBitOr32(aVal, bVal, false),
  bitXor: (aVal, bVal) => evalBitXor32(aVal, bVal, false),
  shr: (aVal, bVal) => evalShr32(aVal, bVal, false),
  shl: (aVal, bVal) => evalShl32(aVal, bVal, false),
};

const pickScalarBinaryOp = (
  kind: TslBinaryOp,
  leftTag: TslTypeTag,
): ((aVal: number, bVal: number) => number) => {
  if (isUnsignedIntTag(leftTag)) {
    const uintOp = Option.fromUndefinedOr(UINT_BINARY_OPS[kind]);
    if (Option.isSome(uintOp)) {
      return uintOp.value;
    }
  }
  if (isSignedIntTag(leftTag) && kind === "div") {
    return (aVal, bVal) => Math.trunc(safeDiv(aVal, bVal));
  }
  return SCALAR_BINARY_OPS[kind];
};

const evalComponentBinary = (
  kind: TslBinaryOp,
  operands: Readonly<{ left: readonly number[]; right: readonly number[] }>,
  leftTag: TslTypeTag,
): readonly number[] => {
  const out: number[] = [];
  const count = laneCount(operands.left, operands.right);
  const opFn = pickScalarBinaryOp(kind, leftTag);
  for (let idx = 0; idx < count; idx += STEP) {
    out.push(opFn(broadcastAt(operands.left, idx), broadcastAt(operands.right, idx)));
  }
  return out;
};

export const evalBinary = (
  kind: TslBinaryOp,
  operands: Readonly<{ left: readonly number[]; right: readonly number[] }>,
  tags: Readonly<{ left: TslTypeTag; right: TslTypeTag }>,
): readonly number[] => {
  if (kind === "mul") {
    const matResult = evalMatMulIfApplicable(operands.left, operands.right, tags);
    if (Option.isSome(matResult)) {
      return matResult.value;
    }
  }
  const special = evalSpecialBinary(kind, operands.left, operands.right);
  if (Option.isSome(special)) {
    return special.value;
  }
  return evalComponentBinary(kind, operands, tags.left);
};

const roundHalfEven = (val: number): number => {
  const low = Math.floor(val);
  const rest = val - low;
  if (rest < MIDPOINT || (rest === MIDPOINT && low % PAIR_SIZE === NOTHING)) {
    return low;
  }
  return low + STEP;
};

const asinClamped = (val: number): number =>
  Math.asin(EffNumber.clamp(val, { minimum: -1, maximum: 1 }));

/** @hime5 effect-three.tsl.eval-ops.scalar-unary-ops */
const SCALAR_UNARY_OPS: Readonly<Record<TslUnaryOp, (val: number) => number>> = {
  neg: (val) => -val,
  not: (val) => Number(val === NOTHING),
  abs: Math.abs,
  sqrt: (val) => Math.sqrt(Math.max(NOTHING, val)),
  inverseSqrt: (val) => safeDiv(WHOLE, Math.sqrt(Math.max(NOTHING, val))),
  sin: Math.sin,
  cos: Math.cos,
  acos: (val) => Math.acos(EffNumber.clamp(val, { minimum: -1, maximum: 1 })),
  tan: Math.tan,
  asin: asinClamped,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  asinh: Math.asinh,
  acosh: (val) => Math.acosh(Math.max(WHOLE, val)),
  atanh: Math.atanh,
  log: (val) => safeLog2(val) * Math.LN2,
  ceil: Math.ceil,
  round: roundHalfEven,
  trunc: Math.trunc,
  degrees: (val) => val * RAD_TO_DEG,
  radians: (val) => val * DEG_TO_RAD,
  exp: Math.exp,
  exp2: (val) => SQUARED ** val,
  log2: safeLog2,
  sign: Math.sign,
  floor: Math.floor,
  fract: (val) => val - Math.floor(val),
  normalize: (val) => val,
  length: Math.abs,
  dpdx: () => NOTHING,
  dpdy: () => NOTHING,
  fwidth: () => NOTHING,
};

const vecLength = (vals: readonly number[]): number => {
  let sumSq = 0;
  for (const val of vals) {
    sumSq += val * val;
  }
  return Math.sqrt(sumSq);
};

const evalNormalize = (arg: readonly number[]): readonly number[] => {
  const inv = safeDiv(WHOLE, vecLength(arg));
  const out: number[] = [];
  for (const val of arg) {
    out.push(val * inv);
  }
  return out;
};

export const evalUnary = (kind: TslUnaryOp, arg: readonly number[]): readonly number[] => {
  if (kind === "length") {
    return [vecLength(arg)];
  }
  if (kind === "normalize") {
    return evalNormalize(arg);
  }
  const out: number[] = [];
  const opFn = SCALAR_UNARY_OPS[kind];
  for (const val of arg) {
    out.push(opFn(val));
  }
  return out;
};

const evalSmoothstep = (edge0: number, edge1: number, val: number): number => {
  const denom = edge1 - edge0;
  const raw = safeDiv(val - edge0, denom);
  const clamped = EffNumber.clamp(raw, { minimum: 0, maximum: 1 });
  return clamped * clamped * (WHOLE + VEC2_SIZE - TWICE * clamped);
};

const zeroVector = (count: number): readonly number[] => {
  const out: number[] = [];
  for (let idx = 0; idx < count; idx += STEP) {
    out.push(NOTHING);
  }
  return out;
};

const evalRefract = (
  incident: readonly number[],
  normal: readonly number[],
  eta: number,
): readonly number[] => {
  const dotNI = evalDot(normal, incident)[X_OFFSET] ?? NOTHING;
  const disc = WHOLE - eta * eta * (WHOLE - dotNI * dotNI);
  if (disc < NOTHING) {
    return zeroVector(laneCount(incident, normal));
  }
  const normalScale = eta * dotNI + Math.sqrt(disc);
  const out: number[] = [];
  for (let idx = 0; idx < laneCount(incident, normal); idx += STEP) {
    out.push(eta * broadcastAt(incident, idx) - normalScale * broadcastAt(normal, idx));
  }
  return out;
};

const evalScalarTernary = (
  kind: Exclude<TslTernaryOp, "refract">,
  vals: readonly [number, number, number],
): number => {
  const [first, second, third] = vals;
  switch (kind) {
    case "mix": {
      return first + (second - first) * third;
    }
    case "clamp": {
      return EffNumber.clamp(first, { minimum: second, maximum: third });
    }
    case "smoothstep": {
      return evalSmoothstep(first, second, third);
    }
    default: {
      return first;
    }
  }
};

export const evalTernary = (
  kind: TslTernaryOp,
  args: readonly [readonly number[], readonly number[], readonly number[]],
): readonly number[] => {
  const [first, second, third] = args;
  if (kind === "refract") {
    return evalRefract(first, second, componentAt(third, X_OFFSET));
  }
  const count = Math.max(first.length, second.length, third.length);
  const out: number[] = [];
  for (let idx = 0; idx < count; idx += STEP) {
    out.push(
      evalScalarTernary(kind, [
        broadcastAt(first, idx),
        broadcastAt(second, idx),
        broadcastAt(third, idx),
      ]),
    );
  }
  return out;
};

const swizzleChannel = (ch: string): number => {
  switch (ch) {
    case "x":
    case "r": {
      return NOTHING;
    }
    case "y":
    case "g": {
      return WHOLE;
    }
    case "z":
    case "b": {
      return VEC2_SIZE;
    }
    case "w":
    case "a": {
      return VEC3_SIZE;
    }
    default: {
      return NOTHING;
    }
  }
};

export const evalSwizzle = (target: readonly number[], mask: string): readonly number[] => {
  const out: number[] = [];
  for (const ch of mask) {
    out.push(componentAt(target, swizzleChannel(ch)));
  }
  return out;
};
