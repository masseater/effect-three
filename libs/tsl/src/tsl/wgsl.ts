import { ZERO } from "@effect-three/core/numbers";
import { Array as EffArray } from "effect";

import type { TslTypeTag } from "#/types.ts";

import type {
  TslAst,
  TslBarrierScope,
  TslBinding,
  TslFnDef,
  TslProgram,
  TslStatement,
} from "./ast.ts";
import { emitShaderExpr } from "./shared.ts";
import type { ShaderExprDialect } from "./shared.ts";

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

/** @hime5 effect-three.tsl.wgsl.dialect */
const WGSL_DIALECT: ShaderExprDialect = {
  typeName: wgslType,
  intSuffix: "i",
  formatTexture: (name, uvCode) => `textureSample(${name}, ${name}_sampler, ${uvCode})`,
  formatSelect: (condCode, trueCode, falseCode) => `select(${falseCode}, ${trueCode}, ${condCode})`,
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
  renderStmt: (node: TslStatement) => readonly string[],
): readonly string[] => {
  const inner = emitWgslBlock(stmt.thenBody, renderStmt);
  const alt = emitWgslBlock(stmt.elseBody, renderStmt);
  if (alt.length === ZERO) {
    return [`if (${emitWgslExpr(stmt.cond)}) {`, ...inner, "}"];
  }
  return [`if (${emitWgslExpr(stmt.cond)}) {`, ...inner, "} else {", ...alt, "}"];
};

const emitWgslSwitch = (
  stmt: Extract<TslStatement, { readonly kind: "switch" }>,
  renderStmt: (node: TslStatement) => readonly string[],
): readonly string[] => {
  const parts: string[] = [`switch (${emitWgslExpr(stmt.expr)}) {`];
  for (const branch of stmt.cases) {
    parts.push(`case ${branch.match}: {`, ...emitWgslBlock(branch.body, renderStmt), "}");
  }
  parts.push("default: {", ...emitWgslBlock(stmt.fallback, renderStmt), "}", "}");
  return parts;
};

const emitWgslStmtLines = (stmt: TslStatement): readonly string[] => {
  switch (stmt.kind) {
    case "let": {
      return [`let ${stmt.name} = ${emitWgslExpr(stmt.value)};`];
    }
    case "assign": {
      return [`${stmt.target} = ${emitWgslExpr(stmt.value)};`];
    }
    case "atomic-add": {
      return [
        `atomicAdd(&${stmt.buffer}[${emitWgslExpr(stmt.index)}], ${emitWgslExpr(stmt.delta)});`,
      ];
    }
    case "barrier": {
      return [emitWgslBarrier(stmt.scope)];
    }
    case "if": {
      return emitWgslIf(stmt, emitWgslStmtLines);
    }
    case "loop": {
      return [
        `for (var ${stmt.indexName} = 0u; ${stmt.indexName} < ${stmt.count}u; ${stmt.indexName} = ${stmt.indexName} + 1u) {`,
        ...emitWgslBlock(stmt.body, emitWgslStmtLines),
        "}",
      ];
    }
    case "switch": {
      return emitWgslSwitch(stmt, emitWgslStmtLines);
    }
    case "return": {
      return [`return ${emitWgslExpr(stmt.value)};`];
    }
    default: {
      return [];
    }
  }
};

const wgslEntryHeader = (program: TslProgram): string => {
  if (program.stage === "compute") {
    const [wx, wy, wz] = program.workgroupSize;
    return `@compute @workgroup_size(${wx}, ${wy}, ${wz}) fn ${program.entryName}() {`;
  }
  if (program.stage === "vertex") {
    return `@vertex fn ${program.entryName}() -> @builtin(position) vec4<f32> {`;
  }
  return `@fragment fn ${program.entryName}() -> @location(0) vec4<f32> {`;
};

const collectWgslBody = (program: TslProgram): readonly string[] => {
  const lines: string[] = [...emitWgslBlock(program.statements, emitWgslStmtLines)];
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
  return [
    `fn ${helper.name}(${EffArray.join(params, ", ")}) -> ${wgslType(helper.returnType)} {`,
    ...emitWgslBlock(helper.body, emitWgslStmtLines),
    "}",
  ];
};

export const compileWgsl = (program: TslProgram): string => {
  const lines: string[] = [];
  for (const binding of program.bindings) {
    lines.push(emitWgslBinding(binding));
  }
  for (const helper of program.helpers) {
    lines.push(...emitWgslHelper(helper));
  }
  lines.push(wgslEntryHeader(program), ...collectWgslBody(program), "}");
  return EffArray.join(lines, "\n");
};
