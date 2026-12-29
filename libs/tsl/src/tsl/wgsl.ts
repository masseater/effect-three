import { ZERO } from "@effect-three/core/numbers";
import { Array as EffArray } from "effect";

import type { TslTypeTag } from "#/types.ts";

import type {
  TslAst,
  TslBarrierScope,
  TslBinaryOp,
  TslBinding,
  TslFnDef,
  TslProgram,
  TslStageIo,
  TslStatement,
  TslUnaryOp,
} from "./ast.ts";
import { collectStageIoNames, emitShaderExpr } from "./shared.ts";
import type { ShaderExprDialect } from "./shared.ts";

/** @hime5 effect-three.tsl.wgsl.stmt-ctx */
interface WgslStmtContext {
  readonly varyingTargets: ReadonlySet<string>;
  readonly reassignedLocals: ReadonlySet<string>;
  readonly vertexStageIo: boolean;
  readonly isComputeEntry: boolean;
  readonly dialect: ShaderExprDialect;
}

/** @hime5 effect-three.tsl.wgsl.empty-set */
const EMPTY_STRING_SET: ReadonlySet<string> = new Set<string>();

/** @hime5 effect-three.tsl.wgsl.type-names */
const WGSL_TYPES: Readonly<Record<TslTypeTag, string>> = {
  float: "f32",
  int: "i32",
  uint: "u32",
  bool: "bool",
  vec2: "vec2<f32>",
  vec3: "vec3<f32>",
  vec4: "vec4<f32>",
  mat3: "mat3x3<f32>",
  mat4: "mat4x4<f32>",
  void: "void",
};

const wgslType = (tag: TslTypeTag): string => WGSL_TYPES[tag];

const wgslUnaryName = (kind: TslUnaryOp): string => kind;

const wgslBinaryName = (kind: TslBinaryOp): string => kind;

/** @hime5 effect-three.tsl.wgsl.dialect */
const WGSL_DIALECT: ShaderExprDialect = {
  typeName: wgslType,
  intSuffix: "i",
  formatTexture: (name, uvCode) => `textureSample(${name}, ${name}_sampler, ${uvCode})`,
  formatSelect: (condCode, trueCode, falseCode) => `select(${falseCode}, ${trueCode}, ${condCode})`,
  formatVarying: (name) => name,
  unaryName: wgslUnaryName,
  binaryName: wgslBinaryName,
};

export const emitWgslExpr = (ast: TslAst): string => emitShaderExpr(ast, WGSL_DIALECT);

const wgslStorageElement = (binding: TslBinding): string => {
  if (binding.atomic === true) {
    return `atomic<${wgslType(binding.type)}>`;
  }
  return wgslType(binding.type);
};

const emitWgslBinding = (binding: TslBinding): string => {
  const prefix = `@group(0) @binding(${binding.bindingIndex})`;
  switch (binding.kind) {
    case "uniform": {
      return `${prefix} var<uniform> ${binding.name}: ${wgslType(binding.type)};`;
    }
    case "storage": {
      return `${prefix} var<storage, read_write> ${binding.name}: array<${wgslStorageElement(binding)}>;`;
    }
    case "texture": {
      return `${prefix} var ${binding.name}: texture_2d<f32>;`;
    }
    case "sampler": {
      return `${prefix} var ${binding.name}: sampler;`;
    }
    default: {
      return "";
    }
  }
};

const emitWgslBarrier = (scope: TslBarrierScope): string => {
  if (scope === "workgroup") {
    return "workgroupBarrier();";
  }
  return "storageBarrier();";
};

const switchBranchLists = (
  stmt: Extract<TslStatement, { readonly kind: "switch" }>,
): readonly (readonly TslStatement[])[] => {
  const out: (readonly TslStatement[])[] = [];
  for (const branch of stmt.cases) {
    out.push(branch.body);
  }
  out.push(stmt.fallback);
  return out;
};

const childStatementLists = (stmt: TslStatement): readonly (readonly TslStatement[])[] => {
  if (stmt.kind === "if") {
    return [stmt.thenBody, stmt.elseBody];
  }
  if (stmt.kind === "loop") {
    return [stmt.body];
  }
  if (stmt.kind === "switch") {
    return switchBranchLists(stmt);
  }
  return [];
};

const collectAssignedNames = (stmts: readonly TslStatement[]): readonly string[] => {
  const names: string[] = [];
  for (const stmt of stmts) {
    if (stmt.kind === "assign") {
      names.push(stmt.target);
    }
    for (const nested of childStatementLists(stmt)) {
      names.push(...collectAssignedNames(nested));
    }
  }
  return names;
};

const emitWgslBlock = (
  stmts: readonly TslStatement[],
  renderStmt: (stmt: TslStatement) => readonly string[],
): readonly string[] => {
  const lines: string[] = [];
  for (const item of stmts) {
    lines.push(...renderStmt(item));
  }
  return lines;
};

const emitWgslIf = (
  stmt: Extract<TslStatement, { readonly kind: "if" }>,
  ctx: WgslStmtContext,
  renderStmt: (node: TslStatement) => readonly string[],
): readonly string[] => {
  const inner = emitWgslBlock(stmt.thenBody, renderStmt);
  const alt = emitWgslBlock(stmt.elseBody, renderStmt);
  const condCode = emitShaderExpr(stmt.cond, ctx.dialect);
  if (alt.length === ZERO) {
    return [`if (${condCode}) {`, ...inner, "}"];
  }
  return [`if (${condCode}) {`, ...inner, "} else {", ...alt, "}"];
};

const emitWgslSwitch = (
  stmt: Extract<TslStatement, { readonly kind: "switch" }>,
  ctx: WgslStmtContext,
  renderStmt: (node: TslStatement) => readonly string[],
): readonly string[] => {
  const parts: string[] = [`switch (${emitShaderExpr(stmt.expr, ctx.dialect)}) {`];
  for (const branch of stmt.cases) {
    parts.push(`case ${branch.match}: {`, ...emitWgslBlock(branch.body, renderStmt), "}");
  }
  parts.push("default: {", ...emitWgslBlock(stmt.fallback, renderStmt), "}", "}");
  return parts;
};

const emitWgslLet = (
  stmt: Extract<TslStatement, { readonly kind: "let" }>,
  ctx: WgslStmtContext,
): string => {
  const valCode = emitShaderExpr(stmt.value, ctx.dialect);
  if (ctx.reassignedLocals.has(stmt.name) && !ctx.varyingTargets.has(stmt.name)) {
    return `var ${stmt.name} = ${valCode};`;
  }
  return `let ${stmt.name} = ${valCode};`;
};

const emitWgslAssign = (
  stmt: Extract<TslStatement, { readonly kind: "assign" }>,
  ctx: WgslStmtContext,
): string => {
  const valCode = emitShaderExpr(stmt.value, ctx.dialect);
  if (ctx.varyingTargets.has(stmt.target)) {
    return `out_vert.${stmt.target} = ${valCode};`;
  }
  return `${stmt.target} = ${valCode};`;
};

const emitWgslReturn = (
  stmt: Extract<TslStatement, { readonly kind: "return" }>,
  ctx: WgslStmtContext,
): readonly string[] => {
  if (ctx.vertexStageIo) {
    return [`out_vert.position = ${emitShaderExpr(stmt.value, ctx.dialect)};`, "return out_vert;"];
  }
  if (ctx.isComputeEntry) {
    return ["return;"];
  }
  return [`return ${emitShaderExpr(stmt.value, ctx.dialect)};`];
};

type WgslControlStmt = Extract<TslStatement, { readonly kind: "if" | "loop" | "switch" }>;

const emitWgslControlStmt = (
  stmt: WgslControlStmt,
  ctx: WgslStmtContext,
  render: (node: TslStatement) => readonly string[],
): readonly string[] => {
  switch (stmt.kind) {
    case "if": {
      return emitWgslIf(stmt, ctx, render);
    }
    case "loop": {
      return [
        `for (var ${stmt.indexName} = 0u; ${stmt.indexName} < ${stmt.count}u; ${stmt.indexName} = ${stmt.indexName} + 1u) {`,
        ...emitWgslBlock(stmt.body, render),
        "}",
      ];
    }
    case "switch": {
      return emitWgslSwitch(stmt, ctx, render);
    }
    default: {
      return [];
    }
  }
};

const emitWgslStmtLines = (stmt: TslStatement, ctx: WgslStmtContext): readonly string[] => {
  switch (stmt.kind) {
    case "let": {
      return [emitWgslLet(stmt, ctx)];
    }
    case "assign": {
      return [emitWgslAssign(stmt, ctx)];
    }
    case "atomic-add": {
      return [
        `atomicAdd(&${stmt.buffer}[${emitShaderExpr(stmt.index, ctx.dialect)}], ${emitShaderExpr(stmt.delta, ctx.dialect)});`,
      ];
    }
    case "barrier": {
      return [emitWgslBarrier(stmt.scope)];
    }
    case "if":
    case "loop":
    case "switch": {
      return emitWgslControlStmt(stmt, ctx, (node) => emitWgslStmtLines(node, ctx));
    }
    case "return": {
      return emitWgslReturn(stmt, ctx);
    }
    default: {
      return [];
    }
  }
};

const hasVertexStageIo = (program: TslProgram): boolean => {
  if (program.stage !== "vertex") {
    return false;
  }
  return (program.attributes ?? []).length > ZERO || (program.varyings ?? []).length > ZERO;
};

const emitWgslVertexInputStruct = (attrs: readonly TslStageIo[]): readonly string[] => {
  if (attrs.length === ZERO) {
    return [];
  }
  const lines: string[] = ["struct VertexInput {"];
  for (const attr of attrs) {
    lines.push(`  @location(${attr.location}) ${attr.name}: ${wgslType(attr.type)},`);
  }
  lines.push("}");
  return lines;
};

const emitWgslVertexOutputStruct = (varyings: readonly TslStageIo[]): readonly string[] => {
  const lines: string[] = ["struct VertexOutput {", "  @builtin(position) position: vec4<f32>,"];
  for (const varying of varyings) {
    lines.push(`  @location(${varying.location}) ${varying.name}: ${wgslType(varying.type)},`);
  }
  lines.push("}");
  return lines;
};

const emitWgslVertexHeader = (program: TslProgram): string => {
  if (!hasVertexStageIo(program)) {
    return `@vertex fn ${program.entryName}() -> @builtin(position) vec4<f32> {`;
  }
  if ((program.attributes ?? []).length > ZERO) {
    return `@vertex fn ${program.entryName}(in_vert: VertexInput) -> VertexOutput {`;
  }
  return `@vertex fn ${program.entryName}() -> VertexOutput {`;
};

const emitWgslFragmentHeader = (program: TslProgram): string => {
  const varyings = program.varyings ?? [];
  if (varyings.length === ZERO) {
    return `@fragment fn ${program.entryName}() -> @location(0) vec4<f32> {`;
  }
  const params: string[] = [];
  for (const item of varyings) {
    params.push(`@location(${item.location}) ${item.name}: ${wgslType(item.type)}`);
  }
  return `@fragment fn ${program.entryName}(${EffArray.join(params, ", ")}) -> @location(0) vec4<f32> {`;
};

const wgslEntryHeader = (program: TslProgram): string => {
  if (program.stage === "compute") {
    const [wx, wy, wz] = program.workgroupSize;
    return `@compute @workgroup_size(${wx}, ${wy}, ${wz}) fn ${program.entryName}() {`;
  }
  if (program.stage === "vertex") {
    return emitWgslVertexHeader(program);
  }
  return emitWgslFragmentHeader(program);
};

const makeVertexIoDialect = (varyingTargets: ReadonlySet<string>): ShaderExprDialect => ({
  ...WGSL_DIALECT,
  formatVarying: (name): string => {
    if (varyingTargets.has(name)) {
      return `out_vert.${name}`;
    }
    return name;
  },
});

const collectWgslVertexIoBody = (program: TslProgram): readonly string[] => {
  const varyingTargets = collectStageIoNames(program.varyings ?? []);
  const ctx: WgslStmtContext = {
    varyingTargets,
    reassignedLocals: new Set(collectAssignedNames(program.statements)),
    vertexStageIo: true,
    isComputeEntry: false,
    dialect: makeVertexIoDialect(varyingTargets),
  };
  const lines: string[] = [];
  for (const attr of program.attributes ?? []) {
    lines.push(`let ${attr.name} = in_vert.${attr.name};`);
  }
  lines.push(
    "var out_vert: VertexOutput;",
    ...emitWgslBlock(program.statements, (node) => emitWgslStmtLines(node, ctx)),
    `out_vert.position = ${emitShaderExpr(program.output, ctx.dialect)};`,
    "return out_vert;",
  );
  return lines;
};

const collectWgslBody = (program: TslProgram): readonly string[] => {
  if (hasVertexStageIo(program)) {
    return collectWgslVertexIoBody(program);
  }
  const ctx: WgslStmtContext = {
    varyingTargets: EMPTY_STRING_SET,
    reassignedLocals: new Set(collectAssignedNames(program.statements)),
    vertexStageIo: false,
    isComputeEntry: program.stage === "compute",
    dialect: WGSL_DIALECT,
  };
  const lines: string[] = [
    ...emitWgslBlock(program.statements, (node) => emitWgslStmtLines(node, ctx)),
  ];
  if (program.stage !== "compute") {
    lines.push(`return ${emitWgslExpr(program.output)};`);
  }
  return lines;
};

const emitWgslHelper = (helper: TslFnDef): readonly string[] => {
  const params: string[] = [];
  for (const param of helper.params) {
    params.push(`${param.name}: ${wgslType(param.type)}`);
  }
  const ctx: WgslStmtContext = {
    varyingTargets: EMPTY_STRING_SET,
    reassignedLocals: new Set(collectAssignedNames(helper.body)),
    vertexStageIo: false,
    isComputeEntry: false,
    dialect: WGSL_DIALECT,
  };
  return [
    `fn ${helper.name}(${EffArray.join(params, ", ")}) -> ${wgslType(helper.returnType)} {`,
    ...emitWgslBlock(helper.body, (node) => emitWgslStmtLines(node, ctx)),
    "}",
  ];
};

export const compileWgsl = (program: TslProgram): string => {
  const lines: string[] = [];
  for (const binding of program.bindings) {
    lines.push(emitWgslBinding(binding));
  }
  if (hasVertexStageIo(program)) {
    lines.push(
      ...emitWgslVertexInputStruct(program.attributes ?? []),
      ...emitWgslVertexOutputStruct(program.varyings ?? []),
    );
  }
  for (const helper of program.helpers) {
    lines.push(...emitWgslHelper(helper));
  }
  lines.push(wgslEntryHeader(program), ...collectWgslBody(program), "}");
  return EffArray.join(lines, "\n");
};
