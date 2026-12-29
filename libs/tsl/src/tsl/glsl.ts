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
import { astTypeOf, emitShaderExpr } from "./shared.ts";
import type { ShaderExprDialect } from "./shared.ts";

/** @hime5 effect-three.tsl.glsl.type-names */
const GLSL_TYPES: Readonly<Record<TslTypeTag, string>> = {
  float: "float",
  int: "int",
  uint: "uint",
  bool: "bool",
  vec2: "vec2",
  vec3: "vec3",
  vec4: "vec4",
  mat3: "mat3",
  mat4: "mat4",
  void: "void",
};

const glslType = (tag: TslTypeTag): string => GLSL_TYPES[tag];

/** @hime5 effect-three.tsl.glsl.dialect */
const GLSL_DIALECT: ShaderExprDialect = {
  typeName: glslType,
  intSuffix: "",
  formatTexture: (name, uvCode) => `texture(${name}, ${uvCode})`,
  formatSelect: (condCode, trueCode, falseCode) =>
    `((${condCode}) ? (${trueCode}) : (${falseCode}))`,
};

export const emitGlslExpr = (ast: TslAst): string => emitShaderExpr(ast, GLSL_DIALECT);

const emitGlslUniform = (binding: TslBinding, isVulkan: boolean): string => {
  if (isVulkan) {
    return `layout(binding = ${binding.bindingIndex}) uniform ${binding.name}_ubo { ${glslType(binding.type)} ${binding.name}; };`;
  }
  return `uniform ${glslType(binding.type)} ${binding.name};`;
};

const emitGlslStorage = (binding: TslBinding, isVulkan: boolean): string => {
  if (!isVulkan) {
    return "";
  }
  return `layout(std430, binding = ${binding.bindingIndex}) buffer ${binding.name}_buf { ${glslType(binding.type)} ${binding.name}[]; };`;
};

const emitGlslBinding = (binding: TslBinding, isVulkan: boolean): string => {
  switch (binding.kind) {
    case "uniform": {
      return emitGlslUniform(binding, isVulkan);
    }
    case "texture": {
      let prefix = "";
      if (isVulkan) {
        prefix = `layout(binding = ${binding.bindingIndex}) `;
      }
      return `${prefix}uniform sampler2D ${binding.name};`;
    }
    case "storage": {
      return emitGlslStorage(binding, isVulkan);
    }
    case "sampler": {
      return "";
    }
    default: {
      return "";
    }
  }
};

const emitGlslBlock = (
  stmts: readonly TslStatement[],
  renderStmt: (stmt: TslStatement) => readonly string[],
): readonly string[] => {
  const out: string[] = [];
  for (const stmt of stmts) {
    out.push(...renderStmt(stmt));
  }
  return out;
};

const emitGlslIf = (
  stmt: Extract<TslStatement, { readonly kind: "if" }>,
  renderStmt: (node: TslStatement) => readonly string[],
): readonly string[] => {
  const inner = emitGlslBlock(stmt.thenBody, renderStmt);
  const alt = emitGlslBlock(stmt.elseBody, renderStmt);
  if (alt.length === ZERO) {
    return [`if (${emitGlslExpr(stmt.cond)}) {`, ...inner, "}"];
  }
  return [`if (${emitGlslExpr(stmt.cond)}) {`, ...inner, "} else {", ...alt, "}"];
};

const emitGlslSwitch = (
  stmt: Extract<TslStatement, { readonly kind: "switch" }>,
  renderStmt: (node: TslStatement) => readonly string[],
): readonly string[] => {
  let suffix = "";
  if (astTypeOf(stmt.expr) === "uint") {
    suffix = "u";
  }
  const lines: string[] = [`switch (${emitGlslExpr(stmt.expr)}) {`];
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
  isVulkan: boolean,
): readonly string[] => {
  if (!isVulkan) {
    return [];
  }
  return [`atomicAdd(${stmt.buffer}[${emitGlslExpr(stmt.index)}], ${emitGlslExpr(stmt.delta)});`];
};

const emitGlslStmtLines = (stmt: TslStatement, isVulkan: boolean): readonly string[] => {
  switch (stmt.kind) {
    case "let": {
      return [`${glslType(astTypeOf(stmt.value))} ${stmt.name} = ${emitGlslExpr(stmt.value)};`];
    }
    case "assign": {
      return [`${stmt.target} = ${emitGlslExpr(stmt.value)};`];
    }
    case "if": {
      return emitGlslIf(stmt, (node) => emitGlslStmtLines(node, isVulkan));
    }
    case "loop": {
      return [
        `for (uint ${stmt.indexName} = 0u; ${stmt.indexName} < ${stmt.count}u; ${stmt.indexName}++) {`,
        ...emitGlslBlock(stmt.body, (node) => emitGlslStmtLines(node, isVulkan)),
        "}",
      ];
    }
    case "switch": {
      return emitGlslSwitch(stmt, (node) => emitGlslStmtLines(node, isVulkan));
    }
    case "barrier": {
      return emitGlslBarrier(stmt.scope, isVulkan);
    }
    case "atomic-add": {
      return emitGlslAtomicAdd(stmt, isVulkan);
    }
    case "return": {
      return [`return ${emitGlslExpr(stmt.value)};`];
    }
    default: {
      return [];
    }
  }
};

const emitGlslHelper = (helper: TslFnDef, isVulkan: boolean): readonly string[] => {
  const params: string[] = [];
  for (const param of helper.params) {
    params.push(`${glslType(param.type)} ${param.name}`);
  }
  return [
    `${glslType(helper.returnType)} ${helper.name}(${EffArray.join(params, ", ")}) {`,
    ...emitGlslBlock(helper.body, (node) => emitGlslStmtLines(node, isVulkan)),
    "}",
  ];
};

const glslStageLines = (program: TslProgram, isVulkan: boolean): readonly string[] => {
  if (isVulkan && program.stage === "compute") {
    const [wx, wy, wz] = program.workgroupSize;
    return [`layout(local_size_x = ${wx}, local_size_y = ${wy}, local_size_z = ${wz}) in;`];
  }
  if (program.stage === "fragment") {
    return ["layout(location = 0) out vec4 fragColor;"];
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

const emitGlslBody = (program: TslProgram, header: string, isVulkan: boolean): string => {
  const render = (node: TslStatement): readonly string[] => emitGlslStmtLines(node, isVulkan);
  const lines = emitGlslHeaderLines(program, header, isVulkan);
  for (const helper of program.helpers) {
    lines.push(...emitGlslHelper(helper, isVulkan));
  }
  lines.push("void main() {", ...emitGlslBlock(program.statements, render));
  if (program.stage === "vertex") {
    lines.push(`gl_Position = ${emitGlslExpr(program.output)};`);
  } else if (program.stage === "fragment") {
    lines.push(`fragColor = ${emitGlslExpr(program.output)};`);
  }
  lines.push("}");
  return EffArray.join(lines, "\n");
};

export const compileGlsl300 = (program: TslProgram): string =>
  emitGlslBody(program, "#version 300 es\nprecision highp float;", false);

export const compileGlslVulkan = (program: TslProgram): string =>
  emitGlslBody(program, "#version 450", true);
