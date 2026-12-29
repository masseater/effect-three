import { ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { Number as EffNumber, Option, Record as EffRecord } from "effect";

import type { TslAst, TslBinaryOp, TslTernaryOp, TslUnaryOp } from "./ast.ts";

/** @hime5 effect-three.tsl.eval.env */
export interface TslEvalEnv {
  readonly uniforms: Readonly<Record<string, readonly number[]>>;
  readonly attributes: Readonly<Record<string, readonly number[]>>;
  readonly varyings: Readonly<Record<string, readonly number[]>>;
}

const componentAt = (vec: readonly number[], index: number): number => vec[index] ?? ZERO;

const laneCount = (left: readonly number[], right: readonly number[]): number =>
  Math.max(left.length, right.length);

const broadcastAt = (vec: readonly number[], index: number): number =>
  vec[index] ?? vec[ZERO] ?? ZERO;

const safeDiv = (num: number, den: number): number => {
  if (den === ZERO) {
    return ZERO;
  }
  return num / den;
};

/** @hime5 effect-three.tsl.eval.scalar-binary-ops */
const SCALAR_BINARY_OPS: Readonly<Record<TslBinaryOp, (aVal: number, bVal: number) => number>> = {
  add: (aVal, bVal) => aVal + bVal,
  sub: (aVal, bVal) => aVal - bVal,
  mul: (aVal, bVal) => aVal * bVal,
  div: safeDiv,
  pow: (aVal, bVal) => aVal ** bVal,
  min: Math.min,
  max: Math.max,
  dot: (aVal, bVal) => aVal * bVal,
  cross: () => ZERO,
};

const evalScalarBinary = (kind: TslBinaryOp, aVal: number, bVal: number): number =>
  SCALAR_BINARY_OPS[kind](aVal, bVal);

const evalDot = (left: readonly number[], right: readonly number[]): readonly number[] => {
  let total = ZERO;
  const count = laneCount(left, right);
  for (let idx = ZERO; idx < count; idx += ONE) {
    total += broadcastAt(left, idx) * broadcastAt(right, idx);
  }
  return [total];
};

const evalCross = (left: readonly number[], right: readonly number[]): readonly number[] => {
  const ax = componentAt(left, ZERO);
  const ay = componentAt(left, ONE);
  const az = componentAt(left, TWO);
  const bx = componentAt(right, ZERO);
  const by = componentAt(right, ONE);
  const bz = componentAt(right, TWO);
  return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
};

const evalBinary = (
  kind: TslBinaryOp,
  left: readonly number[],
  right: readonly number[],
): readonly number[] => {
  if (kind === "dot") {
    return evalDot(left, right);
  }
  if (kind === "cross") {
    return evalCross(left, right);
  }
  const out: number[] = [];
  const count = laneCount(left, right);
  for (let idx = ZERO; idx < count; idx += ONE) {
    out.push(evalScalarBinary(kind, broadcastAt(left, idx), broadcastAt(right, idx)));
  }
  return out;
};

/** @hime5 effect-three.tsl.eval.scalar-unary-ops */
const SCALAR_UNARY_OPS: Readonly<Record<TslUnaryOp, (val: number) => number>> = {
  neg: (val) => -val,
  abs: Math.abs,
  sqrt: (val) => Math.sqrt(Math.max(ZERO, val)),
  sin: Math.sin,
  cos: Math.cos,
  floor: Math.floor,
  fract: (val) => val - Math.floor(val),
  normalize: (val) => val,
  length: Math.abs,
};

const evalScalarUnary = (kind: TslUnaryOp, val: number): number => SCALAR_UNARY_OPS[kind](val);

const vecLength = (vals: readonly number[]): number => {
  let sumSq = ZERO;
  for (const val of vals) {
    sumSq += val * val;
  }
  return Math.sqrt(sumSq);
};

const evalNormalize = (arg: readonly number[]): readonly number[] => {
  const inv = safeDiv(ONE, vecLength(arg));
  const out: number[] = [];
  for (const val of arg) {
    out.push(val * inv);
  }
  return out;
};

const evalUnary = (kind: TslUnaryOp, arg: readonly number[]): readonly number[] => {
  if (kind === "length") {
    return [vecLength(arg)];
  }
  if (kind === "normalize") {
    return evalNormalize(arg);
  }
  const out: number[] = [];
  for (const val of arg) {
    out.push(evalScalarUnary(kind, val));
  }
  return out;
};

const evalSmoothstep = (edge0: number, edge1: number, val: number): number => {
  const denom = edge1 - edge0;
  const raw = safeDiv(val - edge0, denom);
  const clamped = EffNumber.clamp(raw, { minimum: ZERO, maximum: ONE });
  return clamped * clamped * (ONE + TWO - TWO * clamped);
};

const evalScalarTernary = (kind: TslTernaryOp, vals: readonly [number, number, number]): number => {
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

const evalTernary = (
  kind: TslTernaryOp,
  args: readonly [readonly number[], readonly number[], readonly number[]],
): readonly number[] => {
  const [first, second, third] = args;
  const count = Math.max(first.length, second.length, third.length);
  const out: number[] = [];
  for (let idx = ZERO; idx < count; idx += ONE) {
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

const lookupEnv = (
  table: Readonly<Record<string, readonly number[]>>,
  name: string,
): readonly number[] => Option.getOrElse(EffRecord.get(table, name), () => [ZERO]);

const swizzleChannel = (ch: string): number => {
  switch (ch) {
    case "x":
    case "r": {
      return ZERO;
    }
    case "y":
    case "g": {
      return ONE;
    }
    case "z":
    case "b": {
      return TWO;
    }
    case "w":
    case "a": {
      return TWO + ONE;
    }
    default: {
      return ZERO;
    }
  }
};

const evalSwizzle = (target: readonly number[], mask: string): readonly number[] => {
  const out: number[] = [];
  for (const ch of mask) {
    out.push(componentAt(target, swizzleChannel(ch)));
  }
  return out;
};

const evalSelectAst = (
  ast: Extract<TslAst, { readonly op: "select" }>,
  env: TslEvalEnv,
  evaluate: (node: TslAst, ctx: TslEvalEnv) => readonly number[],
): readonly number[] => {
  if (componentAt(evaluate(ast.cond, env), ZERO) !== ZERO) {
    return evaluate(ast.whenTrue, env);
  }
  return evaluate(ast.whenFalse, env);
};

type TslEvalCompoundAst = Extract<
  TslAst,
  { readonly op: "binary" | "unary" | "ternary" | "select" | "swizzle" }
>;

const evalCompoundAst = (
  ast: TslEvalCompoundAst,
  env: TslEvalEnv,
  evaluate: (node: TslAst, ctx: TslEvalEnv) => readonly number[],
): readonly number[] => {
  switch (ast.op) {
    case "binary": {
      return evalBinary(ast.kind, evaluate(ast.left, env), evaluate(ast.right, env));
    }
    case "unary": {
      return evalUnary(ast.kind, evaluate(ast.arg, env));
    }
    case "ternary": {
      return evalTernary(ast.kind, [
        evaluate(ast.first, env),
        evaluate(ast.second, env),
        evaluate(ast.third, env),
      ]);
    }
    case "select": {
      return evalSelectAst(ast, env, evaluate);
    }
    case "swizzle": {
      return evalSwizzle(evaluate(ast.target, env), ast.mask);
    }
    default: {
      return [ZERO];
    }
  }
};

export const evalAst = (ast: TslAst, env: TslEvalEnv): readonly number[] => {
  switch (ast.op) {
    case "literal": {
      return ast.values;
    }
    case "uniform": {
      return lookupEnv(env.uniforms, ast.name);
    }
    case "attribute": {
      return lookupEnv(env.attributes, ast.name);
    }
    case "varying": {
      return lookupEnv(env.varyings, ast.name);
    }
    case "storage":
    case "texture":
    case "call": {
      return [ZERO];
    }
    case "binary":
    case "unary":
    case "ternary":
    case "select":
    case "swizzle": {
      return evalCompoundAst(ast, env, evalAst);
    }
    default: {
      return [ZERO];
    }
  }
};
