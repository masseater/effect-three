import { ZERO } from "@effect-three/core/numbers";
import { Array as EffArray, String as EffString } from "effect";

import type { TslTypeTag } from "#/types.ts";

import type { TslAst, TslBinaryOp, TslStageIo, TslUnaryOp } from "./ast.ts";

export const collectStageIoNames = (items: readonly TslStageIo[]): ReadonlySet<string> => {
  const names: string[] = [];
  for (const item of items) {
    names.push(item.name);
  }
  return new Set(names);
};

/** @hime5 effect-three.tsl.shared.expr-dialect */
export interface ShaderExprDialect {
  readonly typeName: (tag: TslTypeTag) => string;
  readonly intSuffix: string;
  readonly formatTexture: (name: string, uvCode: string) => string;
  readonly formatSelect: (condCode: string, trueCode: string, falseCode: string) => string;
  readonly formatVarying: (name: string) => string;
  readonly unaryName: (kind: TslUnaryOp) => string;
  readonly binaryName: (kind: TslBinaryOp) => string;
}

type TslAccessAst = Extract<
  TslAst,
  { readonly op: "storage" | "texture" | "swizzle" | "call" | "construct" }
>;

type TslMathAst = Extract<TslAst, { readonly op: "binary" | "unary" | "ternary" | "select" }>;

export const isScalarTag = (tag: TslTypeTag): boolean =>
  tag === "float" || tag === "int" || tag === "uint" || tag === "bool";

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
  eq: false,
  neq: false,
  lt: false,
  lte: false,
  gt: false,
  gte: false,
  and: false,
  or: false,
};

export const isNamedBinaryOp = (kind: TslBinaryOp): boolean => NAMED_BINARY_OPS[kind];

export const astTypeOf = (ast: TslAst): TslTypeTag => {
  if (ast.op === "texture") {
    return "vec4";
  }
  return ast.type;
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
  eq: "==",
  neq: "!=",
  lt: "<",
  lte: "<=",
  gt: ">",
  gte: ">=",
  and: "&&",
  or: "||",
};

export const binaryInfixSymbol = (kind: TslBinaryOp): string => BINARY_SYMBOLS[kind];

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

export const formatShaderScalar = (val: number, tag: TslTypeTag, intSuffix: string): string => {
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

export const formatShaderLiteral = (
  tag: TslTypeTag,
  values: readonly number[],
  spec: Readonly<{ typeName: string; intSuffix: string }>,
): string => {
  if (isScalarTag(tag)) {
    return formatShaderScalar(values[ZERO] ?? ZERO, tag, spec.intSuffix);
  }
  const items: string[] = [];
  for (const val of values) {
    items.push(formatFloat(val));
  }
  return `${spec.typeName}(${EffArray.join(items, ", ")})`;
};

export const formatInfixOrCall = (
  kind: TslBinaryOp,
  operands: Readonly<{ left: string; right: string }>,
  dialect: ShaderExprDialect,
): string => {
  if (kind === "mod") {
    return `(${operands.left} - ${operands.right} * floor(${operands.left} / ${operands.right}))`;
  }
  if (isNamedBinaryOp(kind)) {
    return `${dialect.binaryName(kind)}(${operands.left}, ${operands.right})`;
  }
  return `(${operands.left} ${binaryInfixSymbol(kind)} ${operands.right})`;
};

export const formatShaderCall = (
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

export const formatShaderUnary = (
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

const emitShaderAccess = (
  ast: TslAccessAst,
  dialect: ShaderExprDialect,
  render: (node: TslAst) => string,
): string => {
  switch (ast.op) {
    case "storage": {
      return `${ast.name}[${render(ast.index)}]`;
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
      return formatInfixOrCall(
        ast.kind,
        { left: render(ast.left), right: render(ast.right) },
        dialect,
      );
    }
    case "unary": {
      return formatShaderUnary(ast.kind, render(ast.arg), dialect);
    }
    case "ternary": {
      return `${ast.kind}(${render(ast.first)}, ${render(ast.second)}, ${render(ast.third)})`;
    }
    case "select": {
      return dialect.formatSelect(render(ast.cond), render(ast.whenTrue), render(ast.whenFalse));
    }
    default: {
      return "0.0";
    }
  }
};

export const emitShaderExpr = (ast: TslAst, dialect: ShaderExprDialect): string => {
  const render = (node: TslAst): string => emitShaderExpr(node, dialect);
  switch (ast.op) {
    case "literal": {
      return formatShaderLiteral(ast.type, ast.values, {
        typeName: dialect.typeName(ast.type),
        intSuffix: dialect.intSuffix,
      });
    }
    case "uniform":
    case "attribute":
    case "var": {
      return ast.name;
    }
    case "varying": {
      return dialect.formatVarying(ast.name);
    }
    case "storage":
    case "texture":
    case "swizzle":
    case "call":
    case "construct": {
      return emitShaderAccess(ast, dialect, render);
    }
    case "binary":
    case "unary":
    case "ternary":
    case "select": {
      return emitShaderMath(ast, dialect, render);
    }
    default: {
      return "0.0";
    }
  }
};
