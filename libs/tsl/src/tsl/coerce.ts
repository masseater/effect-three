import { FOUR, ONE, THREE, TWO, ZERO } from "@effect-three/numbers";
import { Option, Predicate } from "effect";

import type { TslNumericScalarTag, TslScalarValueTag, TslTypeTag } from "#/types.ts";

import { boolNode, floatNode, intNode, uintNode } from "./ast.ts";
import type { Expr, TslAst, TslBinaryOp, TslConstructTag, TslTernaryOp } from "./ast.ts";
import { hoistExprDependencies } from "./scope-state.ts";
import {
  astTypeOf,
  isScalarTag,
  isSignedIntTag,
  isUnsignedIntTag,
  isVectorLikeTag,
  scalarTagOf,
} from "./shared.ts";

export { resizeVectorAst } from "./resize.ts";

/** @hime5 effect-three.tsl.coerce.input */
export type TslInput = Expr<TslTypeTag> | number | boolean;

export const isExprInput = (input: unknown): input is Expr<TslTypeTag> =>
  Predicate.isObject(input) && "ast" in input && "type" in input;

const coerceNumberAst = (value: number, preferred?: TslTypeTag): TslAst => {
  if (Predicate.isNotUndefined(preferred) && isSignedIntTag(preferred)) {
    return intNode(value).ast;
  }
  if (Predicate.isNotUndefined(preferred) && isUnsignedIntTag(preferred)) {
    return uintNode(value).ast;
  }
  return floatNode(value).ast;
};

export const coerceAst = (input: TslInput, preferredTag?: TslTypeTag): TslAst => {
  if (Predicate.isBoolean(input)) {
    return boolNode(input).ast;
  }
  if (Predicate.isNumber(input)) {
    return coerceNumberAst(input, preferredTag);
  }
  hoistExprDependencies(input);
  return input.ast;
};

const isConstructTag = (tag: TslTypeTag): tag is TslConstructTag =>
  isVectorLikeTag(tag) || tag === "mat3" || tag === "mat4";

const castScalarAst = (ast: TslAst, elemTag: TslScalarValueTag): TslAst => {
  if (astTypeOf(ast) === elemTag) {
    return ast;
  }
  if (ast.op === "literal") {
    return coerceAst(ast.values[ZERO] ?? ZERO, elemTag);
  }
  return { op: "cast", type: elemTag, value: ast };
};

export const splatAst = (ast: TslAst, targetTag: TslTypeTag): TslAst => {
  const ownTag = astTypeOf(ast);
  if (ownTag === targetTag) {
    return ast;
  }
  if (isScalarTag(ownTag) && isConstructTag(targetTag)) {
    const elem = castScalarAst(ast, scalarTagOf(targetTag));
    return { op: "construct", type: targetTag, parts: [elem] };
  }
  if (isScalarTag(ownTag) && isScalarTag(targetTag)) {
    return castScalarAst(ast, scalarTagOf(targetTag));
  }
  return ast;
};

const resolveBroadcastType = (leftTag: TslTypeTag, rightTag: TslTypeTag): TslTypeTag => {
  if (isVectorLikeTag(leftTag)) {
    return leftTag;
  }
  if (isVectorLikeTag(rightTag)) {
    return rightTag;
  }
  return leftTag;
};

const preferredTagOfPair = (first: TslInput, second: TslInput): Option.Option<TslTypeTag> => {
  if (isExprInput(first) && isVectorLikeTag(first.type)) {
    return Option.some(first.type);
  }
  if (isExprInput(second) && isVectorLikeTag(second.type)) {
    return Option.some(second.type);
  }
  if (isExprInput(first)) {
    return Option.some(first.type);
  }
  if (isExprInput(second)) {
    return Option.some(second.type);
  }
  return Option.none();
};

export const coercePairAst = (
  first: TslInput,
  second: TslInput,
): Readonly<{ first: TslAst; second: TslAst; common: TslTypeTag }> => {
  const preferredOpt = preferredTagOfPair(first, second);
  const preferred = Option.getOrUndefined(preferredOpt);
  const firstAst = coerceAst(first, preferred);
  const secondAst = coerceAst(second, preferred);
  const common = resolveBroadcastType(astTypeOf(firstAst), astTypeOf(secondAst));
  return { first: splatAst(firstAst, common), second: splatAst(secondAst, common), common };
};

const matMulResultTag = (leftTag: TslTypeTag, rightTag: TslTypeTag): TslTypeTag => {
  if (leftTag === "mat4" && rightTag === "vec4") {
    return "vec4";
  }
  if (leftTag === "mat3" && rightTag === "vec3") {
    return "vec3";
  }
  if (leftTag === "mat4" || leftTag === "mat3") {
    return leftTag;
  }
  return rightTag;
};

const isComparisonKind = (kind: TslBinaryOp): boolean =>
  kind === "eq" ||
  kind === "neq" ||
  kind === "lt" ||
  kind === "lte" ||
  kind === "gt" ||
  kind === "gte" ||
  kind === "and" ||
  kind === "or";

const specialBinaryResult = (
  kind: TslBinaryOp,
  left: TslAst,
  right: TslAst,
): Option.Option<Readonly<{ type: TslTypeTag; left: TslAst; right: TslAst }>> => {
  const leftTag = astTypeOf(left);
  const rightTag = astTypeOf(right);
  if (kind === "mul" && (leftTag === "mat4" || leftTag === "mat3")) {
    return Option.some({ type: matMulResultTag(leftTag, rightTag), left, right });
  }
  if (kind === "dot" || kind === "distance") {
    return Option.some({ type: "float", left, right });
  }
  if (kind === "shr" || kind === "shl") {
    return Option.some({ type: leftTag, left, right });
  }
  return Option.none();
};

export const broadcastBinaryAst = (
  kind: TslBinaryOp,
  left: TslAst,
  right: TslAst,
): Readonly<{ type: TslTypeTag; left: TslAst; right: TslAst }> => {
  const special = specialBinaryResult(kind, left, right);
  if (Option.isSome(special)) {
    return special.value;
  }
  const common = resolveBroadcastType(astTypeOf(left), astTypeOf(right));
  let outType = common;
  if (isComparisonKind(kind)) {
    outType = "bool";
  }
  return { type: outType, left: splatAst(left, common), right: splatAst(right, common) };
};

const resolveTernaryThird = (kind: TslTernaryOp, third: TslAst, common: TslTypeTag): TslAst => {
  if (kind === "mix" && isVectorLikeTag(common) && isScalarTag(astTypeOf(third))) {
    return castScalarAst(third, "float");
  }
  if (kind === "mix") {
    return third;
  }
  return splatAst(third, common);
};

export const broadcastTernaryAst = (
  kind: TslTernaryOp,
  first: TslAst,
  rest: Readonly<{ second: TslAst; third: TslAst }>,
): Readonly<{ type: TslTypeTag; first: TslAst; second: TslAst; third: TslAst }> => {
  const { second, third } = rest;
  const fTag = astTypeOf(first);
  if (kind === "refract") {
    return { type: fTag, first, second, third: splatAst(third, "float") };
  }
  let common = resolveBroadcastType(fTag, astTypeOf(second));
  if (kind === "smoothstep" && isVectorLikeTag(astTypeOf(third))) {
    common = astTypeOf(third);
  }
  return {
    type: common,
    first: splatAst(first, common),
    second: splatAst(second, common),
    third: resolveTernaryThird(kind, third, common),
  };
};

export const swizzleScalarTag = (targetTag: TslTypeTag): TslNumericScalarTag => {
  if (isSignedIntTag(targetTag)) {
    return "int";
  }
  if (isUnsignedIntTag(targetTag)) {
    return "uint";
  }
  return "float";
};

export const swizzleVec2Tag = (
  targetTag: TslTypeTag,
): Extract<TslTypeTag, "vec2" | "ivec2" | "uvec2"> => {
  if (isSignedIntTag(targetTag)) {
    return "ivec2";
  }
  if (isUnsignedIntTag(targetTag)) {
    return "uvec2";
  }
  return "vec2";
};

export const swizzleVec3Tag = (targetTag: TslTypeTag): Extract<TslTypeTag, "vec3" | "uvec3"> => {
  if (isUnsignedIntTag(targetTag)) {
    return "uvec3";
  }
  return "vec3";
};

export const swizzleTypeTag = (targetTag: TslTypeTag, mask: string): TslTypeTag => {
  const len = mask.length;
  if (len === ONE) {
    return swizzleScalarTag(targetTag);
  }
  if (len === TWO) {
    return swizzleVec2Tag(targetTag);
  }
  if (len === THREE) {
    return swizzleVec3Tag(targetTag);
  }
  if (len === FOUR) {
    return "vec4";
  }
  return "float";
};

export const elementResultTag = (targetTag: TslTypeTag): TslTypeTag => {
  if (targetTag === "mat4") {
    return "vec4";
  }
  if (targetTag === "mat3") {
    return "vec3";
  }
  if (isVectorLikeTag(targetTag)) {
    return scalarTagOf(targetTag);
  }
  return targetTag;
};
