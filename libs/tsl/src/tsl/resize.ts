import { NOTHING, VEC2_SIZE, VEC3_SIZE, VEC4_SIZE, WHOLE } from "@effect-three/numbers";
import { String as EffString } from "effect";

import { floatNode, intNode, uintNode } from "./ast.ts";
import type { TslAst, TslConstructTag } from "./ast.ts";
import type { TslScalarValueTag, TslTypeTag } from "./contract.ts";
import { astTypeOf, isScalarTag, isVectorLikeTag, scalarTagOf } from "./shared.ts";

/** @hime5 effect-three.tsl.resize.widths */
const WIDTHS: Readonly<Record<TslTypeTag, number>> = {
  void: 0,
  bool: 1,
  float: 1,
  int: 1,
  uint: 1,
  vec2: 2,
  ivec2: 2,
  uvec2: 2,
  vec3: 3,
  uvec3: 3,
  vec4: 4,
  mat3: 9,
  mat4: 16,
};

const narrowedTag = (source: TslTypeTag, width: number): TslTypeTag => {
  if (width === WHOLE) {
    return scalarTagOf(source);
  }
  if (width === VEC3_SIZE) {
    return "vec3";
  }
  return "vec2";
};

const maskOf = (width: number): string => EffString.slice(NOTHING, width)("xyz");

const castTo = (value: TslAst, type: TslTypeTag): TslAst => {
  if (astTypeOf(value) === type) {
    return value;
  }
  return { op: "cast", type, value };
};

const isScalarTarget = (tag: TslConstructTag | TslScalarValueTag): tag is TslScalarValueTag =>
  isScalarTag(tag);

const narrow = (target: TslAst, type: TslTypeTag): TslAst => {
  const width = WIDTHS[type];
  const narrowed = narrowedTag(astTypeOf(target), width);
  return castTo({ op: "swizzle", type: narrowed, target, mask: maskOf(width) }, type);
};

const paddingFor = (source: number, width: number): readonly number[] => {
  if (width < VEC4_SIZE) {
    return [NOTHING];
  }
  if (source === VEC2_SIZE) {
    return [NOTHING, WHOLE];
  }
  return [WHOLE];
};

const paddingAst = (type: TslTypeTag, value: number): TslAst => {
  const scalar = scalarTagOf(type);
  if (scalar === "int") {
    return intNode(value).ast;
  }
  if (scalar === "uint") {
    return uintNode(value).ast;
  }
  return floatNode(value).ast;
};

const widen = (source: TslAst, type: TslConstructTag): TslAst => {
  const padding = paddingFor(WIDTHS[astTypeOf(source)], WIDTHS[type]);
  const parts = [source];
  for (const value of padding) {
    parts.push(paddingAst(type, value));
  }
  return { op: "construct", type, parts };
};

export const resizeVectorAst = (
  source: TslAst,
  type: TslConstructTag | TslScalarValueTag,
): TslAst => {
  const from = astTypeOf(source);
  const missing = WIDTHS[type] - WIDTHS[from];
  if (missing === NOTHING || !isVectorLikeTag(from)) {
    return { op: "cast", type, value: source };
  }
  if (missing < NOTHING || isScalarTarget(type)) {
    return narrow(source, type);
  }
  return widen(source, type);
};
