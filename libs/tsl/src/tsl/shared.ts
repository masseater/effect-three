import { ZERO } from "@effect-three/core/numbers";
import { Array as EffArray, String as EffString } from "effect";

import type { TslTypeTag } from "#/types.ts";

import type { TslAst, TslBinaryOp } from "./ast.ts";

/** @hime5 effect-three.tsl.shared.expr-dialect */
export interface ShaderExprDialect {
  readonly typeName: (tag: TslTypeTag) => string;
  readonly intSuffix: string;
  readonly formatTexture: (name: string, uvCode: string) => string;
  readonly formatSelect: (condCode: string, trueCode: string, falseCode: string) => string;
}

type TslAccessAst = Extract<TslAst, { readonly op: "storage" | "texture" | "swizzle" | "call" }>;

type TslMathAst = Extract<TslAst, { readonly op: "binary" | "unary" | "ternary" | "select" }>;

export const isScalarTag = (tag: TslTypeTag): boolean =>
  tag === "float" || tag === "int" || tag === "uint" || tag === "bool";

export const isNamedBinaryOp = (kind: TslBinaryOp): boolean =>
  kind === "pow" || kind === "min" || kind === "max" || kind === "dot" || kind === "cross";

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
  pow: "pow",
  min: "min",
  max: "max",
  dot: "dot",
  cross: "cross",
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

export const formatInfixOrCall = (kind: TslBinaryOp, left: string, right: string): string => {
  if (isNamedBinaryOp(kind)) {
    return `${kind}(${left}, ${right})`;
  }
  return `(${left} ${binaryInfixSymbol(kind)} ${right})`;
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
  kind: string,
  arg: TslAst,
  render: (node: TslAst) => string,
): string => {
  if (kind === "neg") {
    return `(-${render(arg)})`;
  }
  return `${kind}(${render(arg)})`;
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
      return formatInfixOrCall(ast.kind, render(ast.left), render(ast.right));
    }
    case "unary": {
      return formatShaderUnary(ast.kind, ast.arg, render);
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
    case "varying": {
      return ast.name;
    }
    case "storage":
    case "texture":
    case "swizzle":
    case "call": {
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
