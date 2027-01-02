import { NOTHING, WHOLE } from "@effect-three/numbers";

import { exprOf } from "./ast.ts";
import type {
  Expr,
  TslBarrierScope,
  TslBinaryOp,
  TslBinding,
  TslFnDef,
  TslProgram,
  TslShaderStage,
  TslStageIo,
  TslStatement,
  TslTernaryOp,
  TslUnaryOp,
  TslVectorTag,
} from "./ast.ts";
import type { TslIntScalarTag, TslTypeTag } from "./contract.ts";

export const binNode = <TTag extends TslTypeTag>(
  kind: TslBinaryOp,
  left: Expr<TTag>,
  right: Expr<TTag>,
): Expr<TTag> =>
  exprOf(left.type, { op: "binary", type: left.type, kind, left: left.ast, right: right.ast });

export const unaryNode = <TTag extends TslTypeTag>(kind: TslUnaryOp, arg: Expr<TTag>): Expr<TTag> =>
  exprOf(arg.type, { op: "unary", type: arg.type, kind, arg: arg.ast });

const ternaryNode = <TTag extends TslTypeTag>(
  kind: TslTernaryOp,
  first: Expr<TTag>,
  rest: Readonly<{ second: Expr<TTag>; third: Expr<TTag> }>,
): Expr<TTag> =>
  exprOf(first.type, {
    op: "ternary",
    type: first.type,
    kind,
    first: first.ast,
    second: rest.second.ast,
    third: rest.third.ast,
  });

export const addNode = <TTag extends TslTypeTag>(left: Expr<TTag>, right: Expr<TTag>): Expr<TTag> =>
  binNode("add", left, right);

export const subNode = <TTag extends TslTypeTag>(left: Expr<TTag>, right: Expr<TTag>): Expr<TTag> =>
  binNode("sub", left, right);

export const mulNode = <TTag extends TslTypeTag>(left: Expr<TTag>, right: Expr<TTag>): Expr<TTag> =>
  binNode("mul", left, right);

export const divNode = <TTag extends TslTypeTag>(left: Expr<TTag>, right: Expr<TTag>): Expr<TTag> =>
  binNode("div", left, right);

export const powNode = <TTag extends TslTypeTag>(left: Expr<TTag>, right: Expr<TTag>): Expr<TTag> =>
  binNode("pow", left, right);

export const minNode = <TTag extends TslTypeTag>(left: Expr<TTag>, right: Expr<TTag>): Expr<TTag> =>
  binNode("min", left, right);

export const maxNode = <TTag extends TslTypeTag>(left: Expr<TTag>, right: Expr<TTag>): Expr<TTag> =>
  binNode("max", left, right);

export const dotNode = <TTag extends TslVectorTag>(
  left: Expr<TTag>,
  right: Expr<TTag>,
): Expr<"float"> =>
  exprOf("float", { op: "binary", type: "float", kind: "dot", left: left.ast, right: right.ast });

export const crossNode = (left: Expr<"vec3">, right: Expr<"vec3">): Expr<"vec3"> =>
  binNode("cross", left, right);

export const absNode = <TTag extends TslTypeTag>(arg: Expr<TTag>): Expr<TTag> =>
  unaryNode("abs", arg);

export const sqrtNode = <TTag extends TslTypeTag>(arg: Expr<TTag>): Expr<TTag> =>
  unaryNode("sqrt", arg);

export const sinNode = <TTag extends TslTypeTag>(arg: Expr<TTag>): Expr<TTag> =>
  unaryNode("sin", arg);

export const cosNode = <TTag extends TslTypeTag>(arg: Expr<TTag>): Expr<TTag> =>
  unaryNode("cos", arg);

export const floorNode = <TTag extends TslTypeTag>(arg: Expr<TTag>): Expr<TTag> =>
  unaryNode("floor", arg);

export const fractNode = <TTag extends TslTypeTag>(arg: Expr<TTag>): Expr<TTag> =>
  unaryNode("fract", arg);

export const negNode = <TTag extends TslTypeTag>(arg: Expr<TTag>): Expr<TTag> =>
  unaryNode("neg", arg);

export const normalizeNode = <TTag extends TslVectorTag>(arg: Expr<TTag>): Expr<TTag> =>
  unaryNode("normalize", arg);

export const lengthNode = <TTag extends TslVectorTag>(arg: Expr<TTag>): Expr<"float"> =>
  exprOf("float", { op: "unary", type: "float", kind: "length", arg: arg.ast });

export const mixNode = <TTag extends TslTypeTag>(
  first: Expr<TTag>,
  second: Expr<TTag>,
  alpha: Expr<TTag>,
): Expr<TTag> => ternaryNode("mix", first, { second, third: alpha });

export const clampNode = <TTag extends TslTypeTag>(
  value: Expr<TTag>,
  low: Expr<TTag>,
  high: Expr<TTag>,
): Expr<TTag> => ternaryNode("clamp", value, { second: low, third: high });

export const smoothstepNode = <TTag extends TslTypeTag>(
  edge0: Expr<TTag>,
  edge1: Expr<TTag>,
  value: Expr<TTag>,
): Expr<TTag> => ternaryNode("smoothstep", edge0, { second: edge1, third: value });

export const selectNode = <TTag extends TslTypeTag>(
  cond: Expr<"bool">,
  whenTrue: Expr<TTag>,
  whenFalse: Expr<TTag>,
): Expr<TTag> =>
  exprOf(whenTrue.type, {
    op: "select",
    type: whenTrue.type,
    cond: cond.ast,
    whenTrue: whenTrue.ast,
    whenFalse: whenFalse.ast,
  });

export const swizzleNode = <TTag extends TslTypeTag>(
  target: Expr<TslTypeTag>,
  mask: string,
  outType: TTag,
): Expr<TTag> => exprOf(outType, { op: "swizzle", type: outType, target: target.ast, mask });

export const composeVec2 = (x: Expr<"float">, y: Expr<"float">): Expr<"vec2"> =>
  exprOf("vec2", { op: "construct", type: "vec2", parts: [x.ast, y.ast] });

export const composeVec3 = (x: Expr<"float">, y: Expr<"float">, zz: Expr<"float">): Expr<"vec3"> =>
  exprOf("vec3", { op: "construct", type: "vec3", parts: [x.ast, y.ast, zz.ast] });

export const vec3FromVec2 = (xy: Expr<"vec2">, zz: Expr<"float">): Expr<"vec3"> =>
  exprOf("vec3", { op: "construct", type: "vec3", parts: [xy.ast, zz.ast] });

export const composeVec4 = (
  x: Expr<"float">,
  y: Expr<"float">,
  rest: Readonly<{ zz: Expr<"float">; ww: Expr<"float"> }>,
): Expr<"vec4"> =>
  exprOf("vec4", {
    op: "construct",
    type: "vec4",
    parts: [x.ast, y.ast, rest.zz.ast, rest.ww.ast],
  });

export const vec4FromVec3 = (xyz: Expr<"vec3">, ww: Expr<"float">): Expr<"vec4"> =>
  exprOf("vec4", { op: "construct", type: "vec4", parts: [xyz.ast, ww.ast] });

export const letStmt = (name: string, value: Expr<TslTypeTag>): TslStatement => ({
  kind: "let",
  name,
  value: value.ast,
});

export const assignStmt = (target: string, value: Expr<TslTypeTag>): TslStatement => ({
  kind: "assign",
  target,
  value: value.ast,
});

export const returnStmt = (value: Expr<TslTypeTag>): TslStatement => ({
  kind: "return",
  value: value.ast,
});

export const ifStmt = (
  cond: Expr<"bool">,
  thenBody: readonly TslStatement[],
  elseBody: readonly TslStatement[] = [],
): TslStatement => ({ kind: "if", cond: cond.ast, thenBody, elseBody });

export const loopStmt = (
  count: number,
  indexName: string,
  body: readonly TslStatement[],
): TslStatement => ({ kind: "loop", count: Math.max(NOTHING, Math.trunc(count)), indexName, body });

export const switchStmt = (
  expr: Expr<TslIntScalarTag>,
  cases: readonly Readonly<{ match: number; body: readonly TslStatement[] }>[],
  fallback: readonly TslStatement[] = [],
): TslStatement => ({ kind: "switch", expr: expr.ast, cases, fallback });

export const atomicAddStmt = (
  buffer: string,
  index: Expr<"uint">,
  delta: Expr<"uint">,
): TslStatement => ({ kind: "atomic-add", buffer, index: index.ast, delta: delta.ast });

export const barrierStmt = (scope: TslBarrierScope): TslStatement => ({
  kind: "barrier",
  scope,
});

export const fnNode = (
  name: string,
  params: readonly Readonly<{ name: string; type: TslTypeTag }>[],
  spec: Readonly<{ returnType: TslTypeTag; body: readonly TslStatement[] }>,
): TslFnDef => ({ name, returnType: spec.returnType, params, body: spec.body });

export const callFnNode = (def: TslFnDef, args: readonly Expr<TslTypeTag>[]): Expr<TslTypeTag> => {
  const astArgs = [];
  for (const arg of args) {
    astArgs.push(arg.ast);
  }
  return exprOf(def.returnType, {
    op: "call",
    type: def.returnType,
    fnName: def.name,
    args: astArgs,
  });
};

export const computeKernel = (
  entryName: string,
  spec: Readonly<{
    bindings?: readonly TslBinding[];
    helpers?: readonly TslFnDef[];
    statements: readonly TslStatement[];
    workgroupSize?: readonly [number, number, number];
  }>,
): TslProgram => ({
  stage: "compute",
  entryName,
  bindings: spec.bindings ?? [],
  helpers: spec.helpers ?? [],
  statements: spec.statements,
  output: { op: "literal", type: "float", values: [NOTHING] },
  workgroupSize: spec.workgroupSize ?? [WHOLE, WHOLE, WHOLE],
});

export const shaderProgram = (
  stage: TslShaderStage,
  output: Expr<"vec4">,
  options: Readonly<{
    entryName?: string;
    bindings?: readonly TslBinding[];
    helpers?: readonly TslFnDef[];
    statements?: readonly TslStatement[];
    attributes?: readonly TslStageIo[];
    varyings?: readonly TslStageIo[];
    writes?: NonNullable<TslProgram["writes"]>;
  }> = {},
): TslProgram => ({
  stage,
  entryName: options.entryName ?? "main",
  bindings: options.bindings ?? [],
  helpers: options.helpers ?? [],
  statements: options.statements ?? [],
  output: output.ast,
  writes: options.writes ?? "color",
  workgroupSize: [WHOLE, WHOLE, WHOLE],
  attributes: options.attributes ?? [],
  varyings: options.varyings ?? [],
});
