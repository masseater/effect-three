import { ZERO } from "@effect-three/core/numbers";
import { Predicate } from "effect";

import type { TslIntScalarTag, TslTypeTag } from "#/types.ts";

import type { TslAst, TslBuiltinName, TslFnDef, TslProgram, TslStatement } from "./ast.ts";

type TslTextureAst = Extract<
  TslAst,
  {
    readonly op:
      | "texture-level"
      | "texture-grad"
      | "texture-gather"
      | "texture-load"
      | "texture-compare"
      | "texture-size"
      | "texture-array"
      | "texture-cube";
  }
>;

/** @hime5 effect-three.tsl.shared-texture.dialect */
export interface ShaderTextureDialect {
  readonly formatTexture: (name: string, uvCode: string) => string;
  readonly formatTextureLevel: (
    ast: Extract<TslAst, { readonly op: "texture-level" }>,
    render: (node: TslAst) => string,
  ) => string;
  readonly formatTextureGrad: (
    ast: Extract<TslAst, { readonly op: "texture-grad" }>,
    render: (node: TslAst) => string,
  ) => string;
  readonly formatTextureGather: (
    ast: Extract<TslAst, { readonly op: "texture-gather" }>,
    render: (node: TslAst) => string,
  ) => string;
  readonly formatTextureLoad: (
    ast: Extract<TslAst, { readonly op: "texture-load" }>,
    render: (node: TslAst) => string,
  ) => string;
  readonly formatTextureCompare: (
    ast: Extract<TslAst, { readonly op: "texture-compare" }>,
    render: (node: TslAst) => string,
  ) => string;
  readonly formatTextureSize: (
    ast: Extract<TslAst, { readonly op: "texture-size" }>,
    render: (node: TslAst) => string,
  ) => string;
  readonly formatTextureArray: (
    ast: Extract<TslAst, { readonly op: "texture-array" }>,
    render: (node: TslAst) => string,
  ) => string;
  readonly formatTextureCube: (
    ast: Extract<TslAst, { readonly op: "texture-cube" }>,
    render: (node: TslAst) => string,
  ) => string;
}

export const builtinTargetName = (name: TslBuiltinName, key?: string): string => {
  if (Predicate.isNotUndefined(key) && key !== "") {
    return `tsl_${name}_${key}`;
  }
  return `tsl_${name}`;
};

export const emitShaderTexture = (
  ast: TslTextureAst,
  dialect: ShaderTextureDialect,
  render: (node: TslAst) => string,
): string => {
  switch (ast.op) {
    case "texture-level": {
      return dialect.formatTextureLevel(ast, render);
    }
    case "texture-grad": {
      return dialect.formatTextureGrad(ast, render);
    }
    case "texture-gather": {
      return dialect.formatTextureGather(ast, render);
    }
    case "texture-load": {
      return dialect.formatTextureLoad(ast, render);
    }
    case "texture-compare": {
      return dialect.formatTextureCompare(ast, render);
    }
    case "texture-size": {
      return dialect.formatTextureSize(ast, render);
    }
    case "texture-array": {
      return dialect.formatTextureArray(ast, render);
    }
    case "texture-cube": {
      return dialect.formatTextureCube(ast, render);
    }
    default: {
      return "vec4(0.0)";
    }
  }
};

const smoothstepLiterals = (
  resultType: TslTypeTag,
  typeName: (tag: TslTypeTag) => string,
): Readonly<{ zeroLit: string; oneLit: string; threeLit: string }> => {
  if (resultType === "float") {
    return { zeroLit: "0.0", oneLit: "1.0", threeLit: "3.0" };
  }
  const vecName = typeName(resultType);
  return { zeroLit: `${vecName}(0.0)`, oneLit: `${vecName}(1.0)`, threeLit: `${vecName}(3.0)` };
};

export const formatSmoothstepAlgebraic = (
  args: readonly [string, string, string],
  resultType: TslTypeTag,
  typeName: (tag: TslTypeTag) => string,
): string => {
  const [edge0, edge1, value] = args;
  const lits = smoothstepLiterals(resultType, typeName);
  const unit = `clamp(((${value}) - (${edge0})) / ((${edge1}) - (${edge0})), ${lits.zeroLit}, ${lits.oneLit})`;
  return `((${unit}) * (${unit}) * (${lits.threeLit} - 2.0 * (${unit})))`;
};

const optionalAstList = (items: readonly (TslAst | undefined)[]): readonly TslAst[] => {
  const out: TslAst[] = [];
  for (const item of items) {
    if (Predicate.isNotUndefined(item)) {
      out.push(item);
    }
  }
  return out;
};

const textureChildNodes = (ast: TslTextureAst): readonly TslAst[] => {
  switch (ast.op) {
    case "texture-gather": {
      return [ast.uv];
    }
    case "texture-level": {
      return optionalAstList([ast.uv, ast.lod, ast.layer]);
    }
    case "texture-grad": {
      return [ast.uv, ast.ddx, ast.ddy];
    }
    case "texture-load": {
      return optionalAstList([ast.coord, ast.lod]);
    }
    case "texture-compare": {
      return [ast.uv, ast.ref];
    }
    case "texture-size": {
      return optionalAstList([ast.lod]);
    }
    case "texture-array": {
      return optionalAstList([ast.uv, ast.layer, ast.lod]);
    }
    case "texture-cube": {
      return optionalAstList([ast.dir, ast.lod]);
    }
    default: {
      return [];
    }
  }
};

type TslAccessChildAst = Extract<
  TslAst,
  { readonly op: "cast" | "construct" | "index" | "storage" | "texture" | "swizzle" | "call" }
>;

type TslOpChildAst = Extract<TslAst, { readonly op: "binary" | "unary" | "ternary" | "select" }>;

const accessChildNodes = (ast: TslAccessChildAst): readonly TslAst[] => {
  switch (ast.op) {
    case "cast": {
      return [ast.value];
    }
    case "construct": {
      return ast.parts;
    }
    case "index": {
      return [ast.target, ast.index];
    }
    case "storage": {
      return [ast.index];
    }
    case "texture": {
      return [ast.uv];
    }
    case "swizzle": {
      return [ast.target];
    }
    case "call": {
      return ast.args;
    }
    default: {
      return [];
    }
  }
};

const opChildNodes = (ast: TslOpChildAst): readonly TslAst[] => {
  switch (ast.op) {
    case "binary": {
      return [ast.left, ast.right];
    }
    case "unary": {
      return [ast.arg];
    }
    case "ternary": {
      return [ast.first, ast.second, ast.third];
    }
    case "select": {
      return [ast.cond, ast.whenTrue, ast.whenFalse];
    }
    default: {
      return [];
    }
  }
};

const isTextureChildOp = (ast: TslAst): ast is TslTextureAst =>
  ast.op === "texture-level" ||
  ast.op === "texture-grad" ||
  ast.op === "texture-gather" ||
  ast.op === "texture-load" ||
  ast.op === "texture-compare" ||
  ast.op === "texture-size" ||
  ast.op === "texture-array" ||
  ast.op === "texture-cube";

const isOpChildAst = (ast: TslAst): ast is TslOpChildAst =>
  ast.op === "binary" || ast.op === "unary" || ast.op === "ternary" || ast.op === "select";

export const childAstNodes = (ast: TslAst): readonly TslAst[] => {
  if (
    ast.op === "literal" ||
    ast.op === "uniform" ||
    ast.op === "attribute" ||
    ast.op === "varying" ||
    ast.op === "var" ||
    ast.op === "builtin"
  ) {
    return [];
  }
  if (isTextureChildOp(ast)) {
    return textureChildNodes(ast);
  }
  if (isOpChildAst(ast)) {
    return opChildNodes(ast);
  }
  return accessChildNodes(ast);
};

const builtinsInAst = (ast: TslAst): readonly TslBuiltinName[] => {
  if (ast.op === "builtin") {
    return [ast.name];
  }
  const out: TslBuiltinName[] = [];
  for (const child of childAstNodes(ast)) {
    out.push(...builtinsInAst(child));
  }
  return out;
};

const controlStmtAsts = (
  stmt: Extract<TslStatement, { readonly kind: "if" | "loop" | "switch" }>,
): readonly TslAst[] => {
  if (stmt.kind === "if") {
    return [stmt.cond];
  }
  if (stmt.kind === "loop") {
    return optionalAstList([stmt.start, stmt.end]);
  }
  return [stmt.expr];
};

const stmtChildAsts = (stmt: TslStatement): readonly TslAst[] => {
  if (stmt.kind === "let" || stmt.kind === "assign" || stmt.kind === "return") {
    return [stmt.value];
  }
  if (stmt.kind === "atomic-add") {
    return [stmt.index, stmt.delta];
  }
  if (stmt.kind === "texture-store") {
    return [stmt.coord, stmt.value];
  }
  if (stmt.kind === "if" || stmt.kind === "loop" || stmt.kind === "switch") {
    return controlStmtAsts(stmt);
  }
  return [];
};

const switchBlocks = (
  stmt: Extract<TslStatement, { readonly kind: "switch" }>,
): readonly (readonly TslStatement[])[] => {
  const blocks: (readonly TslStatement[])[] = [];
  for (const branch of stmt.cases) {
    blocks.push(branch.body);
  }
  blocks.push(stmt.fallback);
  return blocks;
};

export const stmtChildBlocks = (stmt: TslStatement): readonly (readonly TslStatement[])[] => {
  if (stmt.kind === "if") {
    return [stmt.thenBody, stmt.elseBody];
  }
  if (stmt.kind === "loop") {
    return [stmt.body];
  }
  if (stmt.kind === "switch") {
    return switchBlocks(stmt);
  }
  return [];
};

export const emitShaderBlockLines = (
  stmts: readonly TslStatement[],
  renderStmt: (stmt: TslStatement) => readonly string[],
): readonly string[] => {
  const out: string[] = [];
  for (const stmt of stmts) {
    out.push(...renderStmt(stmt));
  }
  return out;
};

export const emitShaderIfLines = (
  stmt: Extract<TslStatement, { readonly kind: "if" }>,
  condCode: string,
  renderStmt: (node: TslStatement) => readonly string[],
): readonly string[] => {
  const inner = emitShaderBlockLines(stmt.thenBody, renderStmt);
  const alt = emitShaderBlockLines(stmt.elseBody, renderStmt);
  if (alt.length === ZERO) {
    return [`if (${condCode}) {`, ...inner, "}"];
  }
  return [`if (${condCode}) {`, ...inner, "} else {", ...alt, "}"];
};

const builtinsInStmts = (stmts: readonly TslStatement[]): readonly TslBuiltinName[] => {
  const out: TslBuiltinName[] = [];
  for (const stmt of stmts) {
    for (const expr of stmtChildAsts(stmt)) {
      out.push(...builtinsInAst(expr));
    }
    for (const block of stmtChildBlocks(stmt)) {
      out.push(...builtinsInStmts(block));
    }
  }
  return out;
};

export const collectHelperBuiltins = (
  helpers: readonly TslFnDef[],
): ReadonlySet<TslBuiltinName> => {
  const found: TslBuiltinName[] = [];
  for (const helper of helpers) {
    found.push(...builtinsInStmts(helper.body));
  }
  return new Set(found);
};

export const collectProgramBuiltins = (program: TslProgram): ReadonlySet<TslBuiltinName> => {
  const found: TslBuiltinName[] = [
    ...collectHelperBuiltins(program.helpers),
    ...builtinsInStmts(program.statements),
  ];
  if (program.output.op !== "literal" || program.output.values.length > ZERO) {
    found.push(...builtinsInAst(program.output));
  }
  return new Set(found);
};

const isUintAst = (node?: TslAst): boolean =>
  Predicate.isNotUndefined(node) && "type" in node && node.type === "uint";

const resolveLoopIndexType = (
  stmt: Extract<TslStatement, { readonly kind: "loop" }>,
): TslIntScalarTag => {
  if (isUintAst(stmt.start)) {
    return "uint";
  }
  if (Predicate.isUndefined(stmt.start) && isUintAst(stmt.end)) {
    return "uint";
  }
  return "int";
};

const pickBoundCode = (
  node: TslAst | undefined,
  fallback: string,
  render: (item: TslAst) => string,
): string => {
  if (Predicate.isNotUndefined(node)) {
    return render(node);
  }
  return fallback;
};

export const resolveLoopBounds = (
  stmt: Extract<TslStatement, { readonly kind: "loop" }>,
  intSuffix: string,
  render: (node: TslAst) => string,
): Readonly<{ idxType: TslIntScalarTag; startCode: string; endCode: string; suffix: string }> => {
  const idxType = resolveLoopIndexType(stmt);
  let suffix = intSuffix;
  if (idxType === "uint") {
    suffix = "u";
  }
  return {
    idxType,
    startCode: pickBoundCode(stmt.start, `0${suffix}`, render),
    endCode: pickBoundCode(stmt.end, `${stmt.count}${suffix}`, render),
    suffix,
  };
};
