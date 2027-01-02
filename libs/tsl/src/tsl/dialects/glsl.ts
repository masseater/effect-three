import { Array as EffArray, Option, Predicate } from "effect";

import type {
  TslAst,
  TslBarrierScope,
  TslFnDef,
  TslProgram,
  TslStageIo,
  TslStatement,
} from "#/tsl/ast.ts";
import type { TslStage } from "#/tsl/contract.ts";
import { astTypeOf, emitShaderExpr } from "#/tsl/shared.ts";
import type { ShaderExprDialect } from "#/tsl/shared.ts";

import {
  GLSL_ES300_DIALECT,
  GLSL_MATERIAL_DIALECT,
  GLSL_VULKAN_DIALECT,
  emitGlslBinding,
  glslType,
} from "./glsl-dialect.ts";
import { emitShaderBlockLines, emitShaderIfLines, resolveLoopBounds } from "./shader-blocks.ts";
import { shareProgramExprs } from "./share.ts";

/** @hime5 effect-three.tsl.glsl.stmt-ctx */
interface GlslStmtContext {
  readonly isVulkan: boolean;
  readonly entryStage: Option.Option<TslStage>;
  readonly dialect: ShaderExprDialect;
}

export const emitGlslExpr = (ast: TslAst): string => emitShaderExpr(ast, GLSL_ES300_DIALECT);

export const emitGlslMaterialExpr = (ast: TslAst): string =>
  emitShaderExpr(ast, GLSL_MATERIAL_DIALECT);

const dialectFor = (isVulkan: boolean): ShaderExprDialect => {
  if (isVulkan) {
    return GLSL_VULKAN_DIALECT;
  }
  return GLSL_ES300_DIALECT;
};

const emitGlslBlock = emitShaderBlockLines;

const emitGlslIf = (
  stmt: Extract<TslStatement, { readonly kind: "if" }>,
  ctx: GlslStmtContext,
  renderStmt: (node: TslStatement) => readonly string[],
): readonly string[] => emitShaderIfLines(stmt, emitShaderExpr(stmt.cond, ctx.dialect), renderStmt);

const emitGlslDynamicLoopHeader = (
  stmt: Extract<TslStatement, { readonly kind: "loop" }>,
  ctx: GlslStmtContext,
): string => {
  const bounds = resolveLoopBounds(stmt, "", (node) => emitShaderExpr(node, ctx.dialect));
  return `for (${glslType(bounds.idxType)} ${stmt.indexName} = ${bounds.startCode}; ${stmt.indexName} < ${bounds.endCode}; ${stmt.indexName}++) {`;
};

const emitGlslLoop = (
  stmt: Extract<TslStatement, { readonly kind: "loop" }>,
  ctx: GlslStmtContext,
  renderStmt: (node: TslStatement) => readonly string[],
): readonly string[] => {
  let header = `for (uint ${stmt.indexName} = 0u; ${stmt.indexName} < ${stmt.count}u; ${stmt.indexName}++) {`;
  if (Predicate.isNotUndefined(stmt.start) || Predicate.isNotUndefined(stmt.end)) {
    header = emitGlslDynamicLoopHeader(stmt, ctx);
  }
  return [header, ...emitGlslBlock(stmt.body, renderStmt), "}"];
};

const emitGlslSwitch = (
  stmt: Extract<TslStatement, { readonly kind: "switch" }>,
  ctx: GlslStmtContext,
  renderStmt: (node: TslStatement) => readonly string[],
): readonly string[] => {
  let suffix = "";
  if (astTypeOf(stmt.expr) === "uint") {
    suffix = "u";
  }
  const lines: string[] = [`switch (${emitShaderExpr(stmt.expr, ctx.dialect)}) {`];
  for (const branch of stmt.cases) {
    lines.push(
      `case ${branch.match}${suffix}:`,
      ...emitGlslBlock(branch.body, renderStmt),
      "break;",
    );
  }
  lines.push("default:", ...emitGlslBlock(stmt.fallback, renderStmt), "break;", "}");
  return lines;
};

const emitGlslBarrier = (scope: TslBarrierScope, isVulkan: boolean): readonly string[] => {
  if (!isVulkan) {
    return [];
  }
  if (scope === "workgroup") {
    return ["memoryBarrierShared();", "barrier();"];
  }
  return ["memoryBarrierBuffer();", "barrier();"];
};

const emitGlslAtomicAdd = (
  stmt: Extract<TslStatement, { readonly kind: "atomic-add" }>,
  ctx: GlslStmtContext,
): readonly string[] => {
  if (!ctx.isVulkan) {
    return [];
  }
  return [
    `atomicAdd(${stmt.buffer}[${emitShaderExpr(stmt.index, ctx.dialect)}], ${emitShaderExpr(stmt.delta, ctx.dialect)});`,
  ];
};

const emitGlslTextureStore = (
  stmt: Extract<TslStatement, { readonly kind: "texture-store" }>,
  ctx: GlslStmtContext,
): readonly string[] => {
  if (!ctx.isVulkan) {
    return [];
  }
  return [
    `imageStore(${stmt.name}, ivec2(${emitShaderExpr(stmt.coord, ctx.dialect)}), ${emitShaderExpr(stmt.value, ctx.dialect)});`,
  ];
};

const emitGlslReturn = (
  stmt: Extract<TslStatement, { readonly kind: "return" }>,
  ctx: GlslStmtContext,
): readonly string[] => {
  const valCode = emitShaderExpr(stmt.value, ctx.dialect);
  if (Option.isNone(ctx.entryStage)) {
    return [`return ${valCode};`];
  }
  if (ctx.entryStage.value === "vertex") {
    return [`gl_Position = ${valCode};`, "return;"];
  }
  if (ctx.entryStage.value === "fragment") {
    return [`fragColor = ${valCode};`, "return;"];
  }
  return ["return;"];
};

type GlslSimpleStmt = Exclude<TslStatement, { readonly kind: "if" | "loop" | "switch" }>;

const emitGlslSimpleStmt = (stmt: GlslSimpleStmt, ctx: GlslStmtContext): readonly string[] => {
  switch (stmt.kind) {
    case "let": {
      return [
        `${glslType(astTypeOf(stmt.value))} ${stmt.name} = ${emitShaderExpr(stmt.value, ctx.dialect)};`,
      ];
    }
    case "assign": {
      return [`${stmt.target} = ${emitShaderExpr(stmt.value, ctx.dialect)};`];
    }
    case "break": {
      return ["break;"];
    }
    case "discard": {
      return ["discard;"];
    }
    case "texture-store": {
      return emitGlslTextureStore(stmt, ctx);
    }
    case "barrier": {
      return emitGlslBarrier(stmt.scope, ctx.isVulkan);
    }
    case "atomic-add": {
      return emitGlslAtomicAdd(stmt, ctx);
    }
    case "return": {
      return emitGlslReturn(stmt, ctx);
    }
    default: {
      return [];
    }
  }
};

const emitGlslStmtLines = (stmt: TslStatement, ctx: GlslStmtContext): readonly string[] => {
  const render = (node: TslStatement): readonly string[] => emitGlslStmtLines(node, ctx);
  if (stmt.kind === "if") {
    return emitGlslIf(stmt, ctx, render);
  }
  if (stmt.kind === "loop") {
    return emitGlslLoop(stmt, ctx, render);
  }
  if (stmt.kind === "switch") {
    return emitGlslSwitch(stmt, ctx, render);
  }
  return emitGlslSimpleStmt(stmt, ctx);
};

const emitGlslHelper = (helper: TslFnDef, isVulkan: boolean): readonly string[] => {
  const params: string[] = [];
  for (const param of helper.params) {
    params.push(`${glslType(param.type)} ${param.name}`);
  }
  const helperCtx: GlslStmtContext = {
    isVulkan,
    entryStage: Option.none(),
    dialect: dialectFor(isVulkan),
  };
  return [
    `${glslType(helper.returnType)} ${helper.name}(${EffArray.join(params, ", ")}) {`,
    ...emitGlslBlock(helper.body, (node) => emitGlslStmtLines(node, helperCtx)),
    "}",
  ];
};

const emitGlslVaryingLine = (
  item: TslStageIo,
  direction: "in" | "out",
  isVulkan: boolean,
): string => {
  if (isVulkan) {
    return `layout(location = ${item.location}) ${direction} ${glslType(item.type)} ${item.name};`;
  }
  return `${direction} ${glslType(item.type)} ${item.name};`;
};

const emitGlslVertexIo = (program: TslProgram, isVulkan: boolean): readonly string[] => {
  const lines: string[] = [];
  for (const attr of program.attributes ?? []) {
    lines.push(`layout(location = ${attr.location}) in ${glslType(attr.type)} ${attr.name};`);
  }
  for (const varying of program.varyings ?? []) {
    lines.push(emitGlslVaryingLine(varying, "out", isVulkan));
  }
  return lines;
};

const emitGlslFragmentIo = (program: TslProgram, isVulkan: boolean): readonly string[] => {
  const lines: string[] = [];
  for (const varying of program.varyings ?? []) {
    lines.push(emitGlslVaryingLine(varying, "in", isVulkan));
  }
  lines.push("layout(location = 0) out vec4 fragColor;");
  return lines;
};

const glslStageLines = (program: TslProgram, isVulkan: boolean): readonly string[] => {
  if (isVulkan && program.stage === "compute") {
    const [wx, wy, wz] = program.workgroupSize;
    return [`layout(local_size_x = ${wx}, local_size_y = ${wy}, local_size_z = ${wz}) in;`];
  }
  if (program.stage === "vertex") {
    return emitGlslVertexIo(program, isVulkan);
  }
  if (program.stage === "fragment") {
    return emitGlslFragmentIo(program, isVulkan);
  }
  return [];
};

const emitGlslHeaderLines = (program: TslProgram, header: string, isVulkan: boolean): string[] => {
  const lines: string[] = [header];
  for (const binding of program.bindings) {
    const rendered = emitGlslBinding(binding, isVulkan);
    if (rendered !== "") {
      lines.push(rendered);
    }
  }
  lines.push(...glslStageLines(program, isVulkan));
  return lines;
};

const emitGlslOutputLines = (
  program: TslProgram,
  dialect: ShaderExprDialect,
): readonly string[] => {
  if (program.stage === "vertex") {
    return [`gl_Position = ${emitShaderExpr(program.output, dialect)};`];
  }
  if (program.stage === "fragment") {
    return [`fragColor = ${emitShaderExpr(program.output, dialect)};`];
  }
  return [];
};

const emitGlslBody = (program: TslProgram, header: string, isVulkan: boolean): string => {
  const dialect = dialectFor(isVulkan);
  const ctx: GlslStmtContext = { isVulkan, entryStage: Option.some(program.stage), dialect };
  const lines = emitGlslHeaderLines(program, header, isVulkan);
  for (const helper of program.helpers) {
    lines.push(...emitGlslHelper(helper, isVulkan));
  }
  lines.push(
    "void main() {",
    ...emitGlslBlock(program.statements, (node) => emitGlslStmtLines(node, ctx)),
    ...emitGlslOutputLines(program, dialect),
    "}",
  );
  return EffArray.join(lines, "\n");
};

export const compileGlsl300 = (program: TslProgram): string =>
  emitGlslBody(shareProgramExprs(program), "#version 300 es\nprecision highp float;", false);

export const compileGlslVulkan = (program: TslProgram): string =>
  emitGlslBody(shareProgramExprs(program), "#version 450", true);
