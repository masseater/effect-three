import { NO_ITEMS } from "@effect-three/numbers";
import { Array as EffArray, Predicate } from "effect";

import type {
  TslAst,
  TslBarrierScope,
  TslBuiltinName,
  TslFnDef,
  TslProgram,
  TslStageIo,
  TslStatement,
} from "#/tsl/ast.ts";
import {
  collectHelperBuiltins,
  collectProgramBuiltins,
  stmtChildBlocks,
} from "#/tsl/shared-texture.ts";
import { collectStageIoNames, emitShaderExpr } from "#/tsl/shared.ts";
import type { ShaderExprDialect } from "#/tsl/shared.ts";

import { emitShaderBlockLines, emitShaderIfLines, resolveLoopBounds } from "./shader-blocks.ts";
import { shareProgramExprs } from "./share.ts";
import { WGSL_DIALECT, emitWgslBinding, wgslType } from "./wgsl-dialect.ts";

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

export const emitWgslExpr = (ast: TslAst): string => emitShaderExpr(ast, WGSL_DIALECT);

const emitWgslBarrier = (scope: TslBarrierScope): string => {
  if (scope === "workgroup") {
    return "workgroupBarrier();";
  }
  return "storageBarrier();";
};

const collectAssignedNames = (stmts: readonly TslStatement[]): readonly string[] => {
  const names: string[] = [];
  for (const stmt of stmts) {
    if (stmt.kind === "assign") {
      names.push(stmt.target);
    }
    for (const nested of stmtChildBlocks(stmt)) {
      names.push(...collectAssignedNames(nested));
    }
  }
  return names;
};

const emitWgslBlock = emitShaderBlockLines;

const emitWgslIf = (
  stmt: Extract<TslStatement, { readonly kind: "if" }>,
  ctx: WgslStmtContext,
  renderStmt: (node: TslStatement) => readonly string[],
): readonly string[] => emitShaderIfLines(stmt, emitShaderExpr(stmt.cond, ctx.dialect), renderStmt);

const emitWgslDynamicLoopHeader = (
  stmt: Extract<TslStatement, { readonly kind: "loop" }>,
  ctx: WgslStmtContext,
): string => {
  const bounds = resolveLoopBounds(stmt, "i", (node) => emitShaderExpr(node, ctx.dialect));
  return `for (var ${stmt.indexName}: ${wgslType(bounds.idxType)} = ${bounds.startCode}; ${stmt.indexName} < ${bounds.endCode}; ${stmt.indexName} = ${stmt.indexName} + 1${bounds.suffix}) {`;
};

const emitWgslLoop = (
  stmt: Extract<TslStatement, { readonly kind: "loop" }>,
  ctx: WgslStmtContext,
  renderStmt: (node: TslStatement) => readonly string[],
): readonly string[] => {
  let header = `for (var ${stmt.indexName} = 0u; ${stmt.indexName} < ${stmt.count}u; ${stmt.indexName} = ${stmt.indexName} + 1u) {`;
  if (Predicate.isNotUndefined(stmt.start) || Predicate.isNotUndefined(stmt.end)) {
    header = emitWgslDynamicLoopHeader(stmt, ctx);
  }
  return [header, ...emitWgslBlock(stmt.body, renderStmt), "}"];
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

type WgslSimpleStmt = Exclude<TslStatement, WgslControlStmt>;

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
      return emitWgslLoop(stmt, ctx, render);
    }
    case "switch": {
      return emitWgslSwitch(stmt, ctx, render);
    }
    default: {
      return [];
    }
  }
};

const emitWgslSimpleStmt = (stmt: WgslSimpleStmt, ctx: WgslStmtContext): readonly string[] => {
  switch (stmt.kind) {
    case "let": {
      return [emitWgslLet(stmt, ctx)];
    }
    case "assign": {
      return [emitWgslAssign(stmt, ctx)];
    }
    case "break": {
      return ["break;"];
    }
    case "discard": {
      return ["discard;"];
    }
    case "texture-store": {
      return [
        `textureStore(${stmt.name}, ${emitShaderExpr(stmt.coord, ctx.dialect)}, ${emitShaderExpr(stmt.value, ctx.dialect)});`,
      ];
    }
    case "atomic-add": {
      return [
        `atomicAdd(&${stmt.buffer}[${emitShaderExpr(stmt.index, ctx.dialect)}], ${emitShaderExpr(stmt.delta, ctx.dialect)});`,
      ];
    }
    case "barrier": {
      return [emitWgslBarrier(stmt.scope)];
    }
    case "return": {
      return emitWgslReturn(stmt, ctx);
    }
    default: {
      return [];
    }
  }
};

const emitWgslStmtLines = (stmt: TslStatement, ctx: WgslStmtContext): readonly string[] => {
  if (stmt.kind === "if" || stmt.kind === "loop" || stmt.kind === "switch") {
    return emitWgslControlStmt(stmt, ctx, (node) => emitWgslStmtLines(node, ctx));
  }
  return emitWgslSimpleStmt(stmt, ctx);
};

const hasVertexStageIo = (program: TslProgram): boolean => {
  if (program.stage !== "vertex") {
    return false;
  }
  return (program.attributes ?? []).length > NO_ITEMS || (program.varyings ?? []).length > NO_ITEMS;
};

const emitWgslVertexInputStruct = (attrs: readonly TslStageIo[]): readonly string[] => {
  if (attrs.length === NO_ITEMS) {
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

/** @hime5 effect-three.tsl.wgsl.builtin-sets */
interface WgslBuiltinSets {
  readonly all: ReadonlySet<TslBuiltinName>;
  readonly helpers: ReadonlySet<TslBuiltinName>;
}

const wgslVertexParams = (program: TslProgram, sets: WgslBuiltinSets): string => {
  const params: string[] = [];
  if ((program.attributes ?? []).length > NO_ITEMS) {
    params.push("in_vert: VertexInput");
  }
  if (sets.all.has("vertexIndex")) {
    params.push("@builtin(vertex_index) tsl_vertexIndex: u32");
  }
  if (sets.all.has("instanceIndex")) {
    params.push("@builtin(instance_index) tsl_instanceIndex: u32");
  }
  return EffArray.join(params, ", ");
};

const emitWgslVertexHeader = (program: TslProgram, sets: WgslBuiltinSets): string => {
  const params = wgslVertexParams(program, sets);
  if (!hasVertexStageIo(program)) {
    return `@vertex fn ${program.entryName}(${params}) -> @builtin(position) vec4<f32> {`;
  }
  return `@vertex fn ${program.entryName}(${params}) -> VertexOutput {`;
};

/** @hime5 effect-three.tsl.wgsl.fragment-writes */
const FRAGMENT_WRITES: Readonly<Record<NonNullable<TslProgram["writes"]>, string>> = {
  color: "@location(0) vec4<f32>",
  depth: "@builtin(frag_depth) f32",
};

const emitWgslFragmentHeader = (program: TslProgram, sets: WgslBuiltinSets): string => {
  const params: string[] = [];
  if (sets.all.has("screenCoordinate")) {
    let paramName = "tsl_screen_coord";
    if (sets.helpers.has("screenCoordinate")) {
      paramName = "in_tsl_screen_coord";
    }
    params.push(`@builtin(position) ${paramName}: vec4<f32>`);
  }
  for (const item of program.varyings ?? []) {
    params.push(`@location(${item.location}) ${item.name}: ${wgslType(item.type)}`);
  }
  const { entryName, writes = "color" } = program;
  return `@fragment fn ${entryName}(${EffArray.join(params, ", ")}) -> ${FRAGMENT_WRITES[writes]} {`;
};

const emitWgslComputeHeader = (program: TslProgram, sets: WgslBuiltinSets): string => {
  const [wx, wy, wz] = program.workgroupSize;
  let param = "";
  if (sets.all.has("globalId")) {
    let paramName = "tsl_global_id";
    if (sets.helpers.has("globalId")) {
      paramName = "in_tsl_global_id";
    }
    param = `@builtin(global_invocation_id) ${paramName}: vec3<u32>`;
  }
  return `@compute @workgroup_size(${wx}, ${wy}, ${wz}) fn ${program.entryName}(${param}) {`;
};

const wgslEntryHeader = (program: TslProgram, sets: WgslBuiltinSets): string => {
  if (program.stage === "compute") {
    return emitWgslComputeHeader(program, sets);
  }
  if (program.stage === "vertex") {
    return emitWgslVertexHeader(program, sets);
  }
  return emitWgslFragmentHeader(program, sets);
};

const wgslPrivateBuiltinDecls = (
  program: TslProgram,
  helperBuiltins: ReadonlySet<TslBuiltinName>,
): readonly string[] => {
  const decls: string[] = [];
  if (program.stage === "fragment" && helperBuiltins.has("screenCoordinate")) {
    decls.push("var<private> tsl_screen_coord: vec4<f32>;");
  }
  if (program.stage === "compute" && helperBuiltins.has("globalId")) {
    decls.push("var<private> tsl_global_id: vec3<u32>;");
  }
  return decls;
};

const wgslPrivateBuiltinInits = (
  program: TslProgram,
  helperBuiltins: ReadonlySet<TslBuiltinName>,
): readonly string[] => {
  const inits: string[] = [];
  if (program.stage === "fragment" && helperBuiltins.has("screenCoordinate")) {
    inits.push("tsl_screen_coord = in_tsl_screen_coord;");
  }
  if (program.stage === "compute" && helperBuiltins.has("globalId")) {
    inits.push("tsl_global_id = in_tsl_global_id;");
  }
  return inits;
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

const collectWgslBody = (
  program: TslProgram,
  helperBuiltins: ReadonlySet<TslBuiltinName>,
): readonly string[] => {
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
    ...wgslPrivateBuiltinInits(program, helperBuiltins),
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

const emitWgslModulePrefix = (program: TslProgram, sets: WgslBuiltinSets): string[] => {
  const lines: string[] = [];
  for (const binding of program.bindings) {
    lines.push(emitWgslBinding(binding));
  }
  lines.push(...wgslPrivateBuiltinDecls(program, sets.helpers));
  if (hasVertexStageIo(program)) {
    lines.push(
      ...emitWgslVertexInputStruct(program.attributes ?? []),
      ...emitWgslVertexOutputStruct(program.varyings ?? []),
    );
  }
  return lines;
};

export const compileWgsl = (source: TslProgram): string => {
  const program = shareProgramExprs(source);
  const sets: WgslBuiltinSets = {
    all: collectProgramBuiltins(program),
    helpers: collectHelperBuiltins(program.helpers),
  };
  const lines = emitWgslModulePrefix(program, sets);
  for (const helper of program.helpers) {
    lines.push(...emitWgslHelper(helper));
  }
  lines.push(wgslEntryHeader(program, sets), ...collectWgslBody(program, sets.helpers), "}");
  return EffArray.join(lines, "\n");
};
