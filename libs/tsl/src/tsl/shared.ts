import { FOUR, ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { Array as EffArray, String as EffString } from "effect";

import type { TslScalarValueTag, TslTypeTag } from "#/types.ts";

import type { TslAst, TslBinaryOp, TslBuiltinName, TslStageIo, TslUnaryOp } from "./ast.ts";
import { emitShaderTexture, formatSmoothstepAlgebraic } from "./shared-texture.ts";
import type { ShaderTextureDialect } from "./shared-texture.ts";

export const collectStageIoNames = (items: readonly TslStageIo[]): ReadonlySet<string> => {
  const names: string[] = [];
  for (const item of items) {
    names.push(item.name);
  }
  return new Set(names);
};

/** @hime5 effect-three.tsl.shared.expr-dialect */
export interface ShaderExprDialect extends ShaderTextureDialect {
  readonly typeName: (tag: TslTypeTag) => string;
  readonly intSuffix: string;
  readonly formatSelect: (condCode: string, trueCode: string, falseCode: string) => string;
  readonly formatVarying: (name: string) => string;
  readonly formatBuiltin: (name: TslBuiltinName, key?: string) => string;
  readonly formatShiftCount: (
    code: string,
    tags: Readonly<{ left: TslTypeTag; right: TslTypeTag }>,
  ) => string;
  readonly unaryName: (kind: TslUnaryOp) => string;
  readonly binaryName: (kind: TslBinaryOp) => string;
}

type TslAccessAst = Extract<
  TslAst,
  { readonly op: "storage" | "texture" | "swizzle" | "call" | "construct" | "cast" | "index" }
>;

type TslMathAst = Extract<TslAst, { readonly op: "binary" | "unary" | "ternary" | "select" }>;

export const isScalarTag = (tag: TslTypeTag): boolean =>
  tag === "float" || tag === "int" || tag === "uint" || tag === "bool";

export const isVectorLikeTag = (tag: TslTypeTag): boolean =>
  tag === "vec2" ||
  tag === "vec3" ||
  tag === "vec4" ||
  tag === "ivec2" ||
  tag === "uvec2" ||
  tag === "uvec3";

export const isSignedIntTag = (tag: TslTypeTag): boolean => tag === "int" || tag === "ivec2";

export const isUnsignedIntTag = (tag: TslTypeTag): boolean =>
  tag === "uint" || tag === "uvec2" || tag === "uvec3";

/** @hime5 effect-three.tsl.shared.vector-widths */
const VECTOR_WIDTHS: Readonly<Record<TslTypeTag, number>> = {
  float: ONE,
  int: ONE,
  uint: ONE,
  bool: ONE,
  vec2: TWO,
  vec3: THREE,
  vec4: FOUR,
  ivec2: TWO,
  uvec2: TWO,
  uvec3: THREE,
  mat3: THREE,
  mat4: FOUR,
  void: ZERO,
};

export const vectorWidthOf = (tag: TslTypeTag): number => VECTOR_WIDTHS[tag];

export const scalarTagOf = (tag: TslTypeTag): TslScalarValueTag => {
  if (tag === "int" || tag === "ivec2") {
    return "int";
  }
  if (tag === "uint" || tag === "uvec2" || tag === "uvec3") {
    return "uint";
  }
  if (tag === "bool") {
    return "bool";
  }
  return "float";
};

/** @hime5 effect-three.tsl.shared.named-binary-ops */
const NAMED_BINARY_OPS: Readonly<Record<TslBinaryOp, boolean>> = {
  add: false,
  sub: false,
  mul: false,
  div: false,
  mod: false,
  pow: true,
  min: true,
  max: true,
  dot: true,
  cross: true,
  step: true,
  atan2: true,
  reflect: true,
  distance: true,
  eq: false,
  neq: false,
  lt: false,
  lte: false,
  gt: false,
  gte: false,
  and: false,
  or: false,
  bitAnd: false,
  bitOr: false,
  bitXor: false,
  shr: false,
  shl: false,
};

const isNamedBinaryOp = (kind: TslBinaryOp): boolean => NAMED_BINARY_OPS[kind];

export const astTypeOf = (ast: TslAst): TslTypeTag => {
  if (ast.op === "texture-compare") {
    return "float";
  }
  if ("type" in ast) {
    return ast.type;
  }
  return "vec4";
};

/** @hime5 effect-three.tsl.shared.binary-symbols */
const BINARY_SYMBOLS: Readonly<Record<TslBinaryOp, string>> = {
  add: "+",
  sub: "-",
  mul: "*",
  div: "/",
  mod: "mod",
  pow: "pow",
  min: "min",
  max: "max",
  dot: "dot",
  cross: "cross",
  step: "step",
  atan2: "atan2",
  reflect: "reflect",
  distance: "distance",
  eq: "==",
  neq: "!=",
  lt: "<",
  lte: "<=",
  gt: ">",
  gte: ">=",
  and: "&&",
  or: "||",
  bitAnd: "&",
  bitOr: "|",
  bitXor: "^",
  shr: ">>",
  shl: "<<",
};

const binaryInfixSymbol = (kind: TslBinaryOp): string => BINARY_SYMBOLS[kind];

const formatBool = (val: number): string => {
  if (val !== ZERO) {
    return "true";
  }
  return "false";
};

const formatFloat = (val: number): string => {
  if (!Number.isFinite(val)) {
    return "0.0";
  }
  const str = String(val);
  if (
    EffString.includes(".")(str) ||
    EffString.includes("e")(str) ||
    EffString.includes("E")(str)
  ) {
    return str;
  }
  return `${str}.0`;
};

const formatShaderScalar = (val: number, tag: TslTypeTag, intSuffix: string): string => {
  if (tag === "int") {
    return `${Math.trunc(val)}${intSuffix}`;
  }
  if (tag === "uint") {
    return `${Math.max(ZERO, Math.trunc(val))}u`;
  }
  if (tag === "bool") {
    return formatBool(val);
  }
  return formatFloat(val);
};

const formatShaderLiteral = (
  tag: TslTypeTag,
  values: readonly number[],
  spec: Readonly<{ typeName: string; intSuffix: string }>,
): string => {
  if (isScalarTag(tag)) {
    return formatShaderScalar(values[ZERO] ?? ZERO, tag, spec.intSuffix);
  }
  const elemTag = scalarTagOf(tag);
  const items: string[] = [];
  for (const val of values) {
    items.push(formatShaderScalar(val, elemTag, spec.intSuffix));
  }
  return `${spec.typeName}(${EffArray.join(items, ", ")})`;
};

const formatModExpr = (
  operands: Readonly<{ left: string; right: string }>,
  resultType: TslTypeTag,
): string => {
  if (isUnsignedIntTag(resultType)) {
    return `(${operands.left} % ${operands.right})`;
  }
  if (isSignedIntTag(resultType)) {
    return `(((${operands.left} % ${operands.right}) + ${operands.right}) % ${operands.right})`;
  }
  return `(${operands.left} - ${operands.right} * floor(${operands.left} / ${operands.right}))`;
};

const shouldAutoSplatBinary = (kind: TslBinaryOp): boolean =>
  kind !== "dot" &&
  kind !== "cross" &&
  kind !== "reflect" &&
  kind !== "distance" &&
  kind !== "shr" &&
  kind !== "shl";

const splatCodeIfNeeded = (
  code: string,
  tags: Readonly<{ own: TslTypeTag; peer: TslTypeTag }>,
  dialect: ShaderExprDialect,
): string => {
  if (isScalarTag(tags.own) && isVectorLikeTag(tags.peer)) {
    return `${dialect.typeName(tags.peer)}(${code})`;
  }
  return code;
};

const prepareBinaryOperands = (
  ast: Extract<TslAst, { readonly op: "binary" }>,
  dialect: ShaderExprDialect,
  render: (node: TslAst) => string,
): Readonly<{ left: string; right: string }> => {
  const leftTag = astTypeOf(ast.left);
  const rightTag = astTypeOf(ast.right);
  const rawLeft = render(ast.left);
  const rawRight = render(ast.right);
  if (ast.kind === "shr" || ast.kind === "shl") {
    return {
      left: rawLeft,
      right: dialect.formatShiftCount(rawRight, { left: leftTag, right: rightTag }),
    };
  }
  if (!shouldAutoSplatBinary(ast.kind)) {
    return { left: rawLeft, right: rawRight };
  }
  return {
    left: splatCodeIfNeeded(rawLeft, { own: leftTag, peer: rightTag }, dialect),
    right: splatCodeIfNeeded(rawRight, { own: rightTag, peer: leftTag }, dialect),
  };
};

const formatBinaryExpr = (
  ast: Extract<TslAst, { readonly op: "binary" }>,
  dialect: ShaderExprDialect,
  render: (node: TslAst) => string,
): string => {
  const operands = prepareBinaryOperands(ast, dialect, render);
  if (ast.kind === "mod") {
    return formatModExpr(operands, ast.type);
  }
  if (isNamedBinaryOp(ast.kind)) {
    return `${dialect.binaryName(ast.kind)}(${operands.left}, ${operands.right})`;
  }
  return `(${operands.left} ${binaryInfixSymbol(ast.kind)} ${operands.right})`;
};

const formatShaderCall = (
  fnName: string,
  args: readonly TslAst[],
  render: (node: TslAst) => string,
): string => {
  const rendered: string[] = [];
  for (const arg of args) {
    rendered.push(render(arg));
  }
  return `${fnName}(${EffArray.join(rendered, ", ")})`;
};

const formatShaderUnary = (
  kind: TslUnaryOp,
  argCode: string,
  dialect: ShaderExprDialect,
): string => {
  if (kind === "neg") {
    return `(-${argCode})`;
  }
  if (kind === "not") {
    return `(!${argCode})`;
  }
  return `${dialect.unaryName(kind)}(${argCode})`;
};

const formatMixFirst = (
  ast: Extract<TslAst, { readonly op: "ternary" }>,
  first: string,
  dialect: ShaderExprDialect,
): string => {
  if (ast.kind === "mix" && ast.type === "float" && ast.first.op === "literal") {
    return `${dialect.typeName("float")}(${first})`;
  }
  return first;
};

const formatTernaryExpr = (
  ast: Extract<TslAst, { readonly op: "ternary" }>,
  dialect: ShaderExprDialect,
  render: (node: TslAst) => string,
): string => {
  const splat = (node: TslAst): string =>
    splatCodeIfNeeded(render(node), { own: astTypeOf(node), peer: ast.type }, dialect);
  const first = formatMixFirst(ast, splat(ast.first), dialect);
  const second = splat(ast.second);
  let third = render(ast.third);
  if (ast.kind === "clamp" || ast.kind === "smoothstep") {
    third = splat(ast.third);
  }
  if (ast.kind === "smoothstep") {
    return formatSmoothstepAlgebraic([first, second, third], ast.type, dialect.typeName);
  }
  return `${ast.kind}(${first}, ${second}, ${third})`;
};

const emitShaderAccess = (
  ast: TslAccessAst,
  dialect: ShaderExprDialect,
  render: (node: TslAst) => string,
): string => {
  switch (ast.op) {
    case "storage": {
      return `${ast.name}[${render(ast.index)}]`;
    }
    case "index": {
      return `${render(ast.target)}[${render(ast.index)}]`;
    }
    case "cast": {
      return `${dialect.typeName(ast.type)}(${render(ast.value)})`;
    }
    case "texture": {
      return dialect.formatTexture(ast.name, render(ast.uv));
    }
    case "swizzle": {
      return `${render(ast.target)}.${ast.mask}`;
    }
    case "call": {
      return formatShaderCall(ast.fnName, ast.args, render);
    }
    case "construct": {
      return formatShaderCall(dialect.typeName(ast.type), ast.parts, render);
    }
    default: {
      return "0.0";
    }
  }
};

const emitShaderMath = (
  ast: TslMathAst,
  dialect: ShaderExprDialect,
  render: (node: TslAst) => string,
): string => {
  switch (ast.op) {
    case "binary": {
      return formatBinaryExpr(ast, dialect, render);
    }
    case "unary": {
      return formatShaderUnary(ast.kind, render(ast.arg), dialect);
    }
    case "ternary": {
      return formatTernaryExpr(ast, dialect, render);
    }
    case "select": {
      return dialect.formatSelect(render(ast.cond), render(ast.whenTrue), render(ast.whenFalse));
    }
    default: {
      return "0.0";
    }
  }
};

type TslLeafAst = Extract<
  TslAst,
  { readonly op: "literal" | "uniform" | "attribute" | "var" | "varying" | "builtin" }
>;

const isLeafAst = (ast: TslAst): ast is TslLeafAst =>
  ast.op === "literal" ||
  ast.op === "uniform" ||
  ast.op === "attribute" ||
  ast.op === "var" ||
  ast.op === "varying" ||
  ast.op === "builtin";

const isAccessAst = (ast: TslAst): ast is TslAccessAst =>
  ast.op === "storage" ||
  ast.op === "index" ||
  ast.op === "cast" ||
  ast.op === "texture" ||
  ast.op === "swizzle" ||
  ast.op === "call" ||
  ast.op === "construct";

const isMathAst = (ast: TslAst): ast is TslMathAst =>
  ast.op === "binary" || ast.op === "unary" || ast.op === "ternary" || ast.op === "select";

const emitShaderLeaf = (ast: TslLeafAst, dialect: ShaderExprDialect): string => {
  if (ast.op === "literal") {
    return formatShaderLiteral(ast.type, ast.values, {
      typeName: dialect.typeName(ast.type),
      intSuffix: dialect.intSuffix,
    });
  }
  if (ast.op === "varying") {
    return dialect.formatVarying(ast.name);
  }
  if (ast.op === "builtin") {
    return dialect.formatBuiltin(ast.name, ast.key);
  }
  return ast.name;
};

export const emitShaderExpr = (ast: TslAst, dialect: ShaderExprDialect): string => {
  const render = (node: TslAst): string => emitShaderExpr(node, dialect);
  if (isLeafAst(ast)) {
    return emitShaderLeaf(ast, dialect);
  }
  if (isAccessAst(ast)) {
    return emitShaderAccess(ast, dialect, render);
  }
  if (isMathAst(ast)) {
    return emitShaderMath(ast, dialect, render);
  }
  return emitShaderTexture(ast, dialect, render);
};
