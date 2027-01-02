import {
  NOTHING,
  PAIR_SIZE,
  SQUARED,
  STEP,
  TWICE,
  VEC3_SIZE,
  VEC4_SIZE,
  WHOLE,
  X_OFFSET,
} from "@effect-three/numbers";

import type { TslTypeTag } from "#/tsl/contract.ts";
import { isSignedIntTag, isUnsignedIntTag } from "#/tsl/shared.ts";

import { vectorWidthOf } from "./vector-width.ts";

/** @hime5 effect-three.tsl.eval-bits.uint32-mod */
const UINT32_MOD = 4_294_967_296;

/** @hime5 effect-three.tsl.eval-bits.int32-half */
const INT32_HALF = 2_147_483_648;

/** @hime5 effect-three.tsl.eval-bits.bits-32 */
const BITS_32 = 32;

const toUint32 = (val: number): number => {
  const truncated = Math.trunc(val);
  return ((truncated % UINT32_MOD) + UINT32_MOD) % UINT32_MOD;
};

const toInt32 = (val: number): number => {
  const unsigned = toUint32(val);
  if (unsigned >= INT32_HALF) {
    return unsigned - UINT32_MOD;
  }
  return unsigned;
};

export const evalUint32Add = (left: number, right: number): number =>
  toUint32(toUint32(left) + toUint32(right));

export const evalUint32Sub = (left: number, right: number): number =>
  toUint32(toUint32(left) - toUint32(right));

export const evalUint32Mul = (left: number, right: number): number =>
  toUint32(Math.imul(toUint32(left), toUint32(right)));

export const evalUint32Div = (left: number, right: number): number => {
  const den = toUint32(right);
  if (den === NOTHING) {
    return NOTHING;
  }
  return Math.trunc(toUint32(left) / den);
};

export const evalUint32Mod = (left: number, right: number): number => {
  const den = toUint32(right);
  if (den === NOTHING) {
    return NOTHING;
  }
  return toUint32(left) % den;
};

const bitContribution = (
  left: number,
  right: number,
  combine: (bitA: boolean, bitB: boolean) => boolean,
): number => {
  if (combine(left % PAIR_SIZE === WHOLE, right % PAIR_SIZE === WHOLE)) {
    return WHOLE;
  }
  return NOTHING;
};

const combineBits32 = (
  leftVal: number,
  rightVal: number,
  combine: (bitA: boolean, bitB: boolean) => boolean,
): number => {
  let left = toUint32(leftVal);
  let right = toUint32(rightVal);
  let weight = 1;
  let total = 0;
  for (let bit = 0; bit < BITS_32; bit += STEP) {
    total += bitContribution(left, right, combine) * weight;
    left = Math.floor(left / TWICE);
    right = Math.floor(right / TWICE);
    weight *= TWICE;
  }
  return total;
};

const finalizeIntBits = (unsigned: number, signed: boolean): number => {
  if (signed) {
    return toInt32(unsigned);
  }
  return unsigned;
};

export const evalBitAnd32 = (left: number, right: number, signed: boolean): number =>
  finalizeIntBits(
    combineBits32(left, right, (bitA, bitB) => bitA && bitB),
    signed,
  );

export const evalBitOr32 = (left: number, right: number, signed: boolean): number =>
  finalizeIntBits(
    combineBits32(left, right, (bitA, bitB) => bitA || bitB),
    signed,
  );

export const evalBitXor32 = (left: number, right: number, signed: boolean): number =>
  finalizeIntBits(
    combineBits32(left, right, (bitA, bitB) => bitA !== bitB),
    signed,
  );

export const evalShr32 = (left: number, shift: number, signed: boolean): number => {
  const count = toUint32(shift) % BITS_32;
  const divisor = SQUARED ** count;
  if (signed) {
    return Math.floor(toInt32(left) / divisor);
  }
  return Math.floor(toUint32(left) / divisor);
};

export const evalShl32 = (left: number, shift: number, signed: boolean): number => {
  const count = toUint32(shift) % BITS_32;
  const shifted = toUint32(toUint32(left) * SQUARED ** count);
  return finalizeIntBits(shifted, signed);
};

const castSingleScalar = (val: number, targetTag: TslTypeTag): number => {
  if (isSignedIntTag(targetTag)) {
    return toInt32(val);
  }
  if (isUnsignedIntTag(targetTag)) {
    return toUint32(val);
  }
  if (targetTag === "bool") {
    return Number(val !== NOTHING);
  }
  return val;
};

export const evalCastValues = (
  values: readonly number[],
  targetTag: TslTypeTag,
): readonly number[] => {
  const width = vectorWidthOf(targetTag);
  const count = Math.max(values.length, width);
  const out: number[] = [];
  for (let idx = 0; idx < count; idx += STEP) {
    const raw = values[idx] ?? values[X_OFFSET] ?? NOTHING;
    out.push(castSingleScalar(raw, targetTag));
  }
  return out;
};

const indexStride = (targetTag: TslTypeTag, elemTag: TslTypeTag): number => {
  if (targetTag === "mat4") {
    return VEC4_SIZE;
  }
  if (targetTag === "mat3") {
    return VEC3_SIZE;
  }
  return vectorWidthOf(elemTag);
};

export const evalIndexValues = (
  target: readonly number[],
  rawIndex: number,
  spec: Readonly<{ targetTag: TslTypeTag; elemTag: TslTypeTag }>,
): readonly number[] => {
  const stride = indexStride(spec.targetTag, spec.elemTag);
  const start = Math.max(NOTHING, Math.trunc(rawIndex)) * stride;
  const out: number[] = [];
  for (let lane = 0; lane < stride; lane += STEP) {
    out.push(target[start + lane] ?? NOTHING);
  }
  return out;
};
