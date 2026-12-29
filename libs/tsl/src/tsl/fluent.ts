import { ONE } from "@effect-three/core/numbers";
import { Predicate } from "effect";

import type { TslTypeTag } from "#/types.ts";

import { exprOf } from "./ast.ts";
import type { Expr, TslStatement } from "./ast.ts";
import { coerceAst, coercePairAst, splatAst } from "./coerce.ts";
import type { TslInput } from "./coerce.ts";
import {
  buildBinaryExpr,
  buildCompareExpr,
  buildDepthExpr,
  buildElementExpr,
  buildGatherExpr,
  buildGradExpr,
  buildLevelExpr,
  buildLoadExpr,
  buildOneMinusExpr,
  buildReciprocalExpr,
  buildSampleExpr,
  buildSelectExpr,
  buildSwizzleExpr,
  buildTernaryExpr,
  buildTransformDirectionExpr,
  buildUnaryExpr,
} from "./fluent-ops.ts";
import { collectSwizzleDescriptors } from "./fluent-swizzles.ts";
import type { FluentWrap } from "./fluent-swizzles.ts";
import type { TslExpr, TslLogicAndStateMethods, TslMathMethods } from "./fluent-types.ts";
import {
  hoistExprDependencies,
  makeComputeNode,
  recordAssignment,
  recordVarBinding,
} from "./scope-state.ts";
import type { TslObjectUpdateCallback, TslRenderGroup } from "./scope-state.ts";
import { astTypeOf } from "./shared.ts";

const makeBinaryMathPart = <TTag extends TslTypeTag>(
  expr: Expr<TTag>,
  wrap: FluentWrap,
): Pick<TslMathMethods<TTag>, "add" | "sub" | "mul" | "div" | "mod" | "pow" | "min" | "max"> => ({
  add: (rhs) => wrap(buildBinaryExpr("add", expr, rhs)),
  sub: (rhs) => wrap(buildBinaryExpr("sub", expr, rhs)),
  mul: (rhs) => wrap(buildBinaryExpr("mul", expr, rhs)),
  div: (rhs) => wrap(buildBinaryExpr("div", expr, rhs)),
  mod: (rhs) => wrap(buildBinaryExpr("mod", expr, rhs)),
  pow: (rhs) => wrap(buildBinaryExpr("pow", expr, rhs)),
  min: (rhs) => wrap(buildBinaryExpr("min", expr, rhs)),
  max: (rhs) => wrap(buildBinaryExpr("max", expr, rhs)),
});

const makeInterpolatePart = <TTag extends TslTypeTag>(
  expr: Expr<TTag>,
  wrap: FluentWrap,
): Pick<TslMathMethods<TTag>, "clamp" | "mix" | "step" | "smoothstep"> => ({
  clamp: (low, high): TslExpr<TTag> => {
    hoistExprDependencies(expr);
    const built = buildTernaryExpr("clamp", expr.ast, {
      second: coerceAst(low, expr.type),
      third: coerceAst(high, expr.type),
    });
    return wrap(exprOf(expr.type, built.ast));
  },
  mix: (first, second): TslExpr<TslTypeTag> => {
    hoistExprDependencies(expr);
    const pair = coercePairAst(first, second);
    const built = buildTernaryExpr("mix", pair.first, {
      second: pair.second,
      third: expr.ast,
    });
    return wrap(built);
  },
  step: (edge): TslExpr<TTag> => {
    hoistExprDependencies(expr);
    const edgeAst = coerceAst(edge, expr.type);
    const edgeExpr = exprOf(astTypeOf(edgeAst), edgeAst);
    const built = buildBinaryExpr("step", edgeExpr, expr);
    return wrap(exprOf(expr.type, built.ast));
  },
  smoothstep: (edge0, edge1): TslExpr<TTag> => {
    hoistExprDependencies(expr);
    const built = buildTernaryExpr("smoothstep", coerceAst(edge0, expr.type), {
      second: coerceAst(edge1, expr.type),
      third: expr.ast,
    });
    return wrap(exprOf(expr.type, built.ast));
  },
});

const makeUnaryMathPart = <TTag extends TslTypeTag>(
  expr: Expr<TTag>,
  wrap: FluentWrap,
): Pick<
  TslMathMethods<TTag>,
  | "abs"
  | "negate"
  | "oneMinus"
  | "reciprocal"
  | "sqrt"
  | "inverseSqrt"
  | "sin"
  | "cos"
  | "atan"
  | "acos"
  | "tanh"
  | "exp"
  | "exp2"
  | "log2"
  | "floor"
  | "fract"
  | "sign"
> => ({
  abs: () => wrap(buildUnaryExpr("abs", expr)),
  negate: () => wrap(buildUnaryExpr("neg", expr)),
  oneMinus: () => wrap(buildOneMinusExpr(expr)),
  reciprocal: () => wrap(buildReciprocalExpr(expr)),
  sqrt: () => wrap(buildUnaryExpr("sqrt", expr)),
  inverseSqrt: () => wrap(buildUnaryExpr("inverseSqrt", expr)),
  sin: () => wrap(buildUnaryExpr("sin", expr)),
  cos: () => wrap(buildUnaryExpr("cos", expr)),
  atan: (xVal?: TslInput): TslExpr<TTag> => {
    let rhs: TslInput = ONE;
    if (Predicate.isNotUndefined(xVal)) {
      rhs = xVal;
    }
    const built = buildBinaryExpr("atan2", expr, rhs);
    return wrap(exprOf(expr.type, built.ast));
  },
  acos: () => wrap(buildUnaryExpr("acos", expr)),
  tanh: () => wrap(buildUnaryExpr("tanh", expr)),
  exp: () => wrap(buildUnaryExpr("exp", expr)),
  exp2: () => wrap(buildUnaryExpr("exp2", expr)),
  log2: () => wrap(buildUnaryExpr("log2", expr)),
  floor: () => wrap(buildUnaryExpr("floor", expr)),
  fract: () => wrap(buildUnaryExpr("fract", expr)),
  sign: () => wrap(buildUnaryExpr("sign", expr)),
});

const makeVectorMathPart = <TTag extends TslTypeTag>(
  expr: Expr<TTag>,
  wrap: FluentWrap,
): Pick<
  TslMathMethods<TTag>,
  | "reflect"
  | "refract"
  | "distance"
  | "transformDirection"
  | "dot"
  | "cross"
  | "normalize"
  | "length"
> => ({
  reflect: (normal): TslExpr<TTag> => {
    const built = buildBinaryExpr("reflect", expr, normal);
    return wrap(exprOf(expr.type, built.ast));
  },
  refract: (normal, eta): TslExpr<TTag> => {
    hoistExprDependencies(expr);
    const built = buildTernaryExpr("refract", expr.ast, {
      second: coerceAst(normal, expr.type),
      third: coerceAst(eta, "float"),
    });
    return wrap(exprOf(expr.type, built.ast));
  },
  distance: (other): TslExpr<"float"> => {
    const built = buildBinaryExpr("distance", expr, other);
    return wrap(exprOf("float", built.ast));
  },
  transformDirection: (other) => wrap(buildTransformDirectionExpr(expr, other)),
  dot: (other): TslExpr<"float"> => {
    const built = buildBinaryExpr("dot", expr, other);
    return wrap(exprOf("float", built.ast));
  },
  cross: (other): TslExpr<"vec3"> => {
    const built = buildBinaryExpr("cross", expr, other);
    return wrap(exprOf("vec3", built.ast));
  },
  normalize: () => wrap(buildUnaryExpr("normalize", expr)),
  length: (): TslExpr<"float"> => {
    hoistExprDependencies(expr);
    return wrap(exprOf("float", { op: "unary", type: "float", kind: "length", arg: expr.ast }));
  },
});

const makeLogicPart = <TTag extends TslTypeTag>(
  expr: Expr<TTag>,
  wrap: FluentWrap,
): Pick<
  TslLogicAndStateMethods<TTag>,
  | "equal"
  | "notEqual"
  | "lessThan"
  | "lessThanEqual"
  | "greaterThan"
  | "greaterThanEqual"
  | "and"
  | "or"
  | "not"
  | "select"
  | "bitAnd"
  | "bitOr"
  | "bitXor"
  | "shiftRight"
  | "shiftLeft"
> => ({
  equal: (rhs) => wrap(exprOf("bool", buildBinaryExpr("eq", expr, rhs).ast)),
  notEqual: (rhs) => wrap(exprOf("bool", buildBinaryExpr("neq", expr, rhs).ast)),
  lessThan: (rhs) => wrap(exprOf("bool", buildBinaryExpr("lt", expr, rhs).ast)),
  lessThanEqual: (rhs) => wrap(exprOf("bool", buildBinaryExpr("lte", expr, rhs).ast)),
  greaterThan: (rhs) => wrap(exprOf("bool", buildBinaryExpr("gt", expr, rhs).ast)),
  greaterThanEqual: (rhs) => wrap(exprOf("bool", buildBinaryExpr("gte", expr, rhs).ast)),
  and: (rhs) => wrap(exprOf("bool", buildBinaryExpr("and", expr, rhs).ast)),
  or: (rhs) => wrap(exprOf("bool", buildBinaryExpr("or", expr, rhs).ast)),
  not: (): TslExpr<"bool"> => {
    hoistExprDependencies(expr);
    return wrap(exprOf("bool", { op: "unary", type: "bool", kind: "not", arg: expr.ast }));
  },
  select: (whenTrue, whenFalse) => wrap(buildSelectExpr(expr, whenTrue, whenFalse)),
  bitAnd: (rhs) => wrap(exprOf(expr.type, buildBinaryExpr("bitAnd", expr, rhs).ast)),
  bitOr: (rhs) => wrap(exprOf(expr.type, buildBinaryExpr("bitOr", expr, rhs).ast)),
  bitXor: (rhs) => wrap(exprOf(expr.type, buildBinaryExpr("bitXor", expr, rhs).ast)),
  shiftRight: (bits) => wrap(exprOf(expr.type, buildBinaryExpr("shr", expr, bits).ast)),
  shiftLeft: (bits) => wrap(exprOf(expr.type, buildBinaryExpr("shl", expr, bits).ast)),
});

/** @hime5 effect-three.tsl.fluent.expr-meta */
interface TslExprMeta {
  readonly statements?: readonly TslStatement[];
  readonly onObjectUpdates?: readonly TslObjectUpdateCallback[];
  readonly onSetGroup?: (group: TslRenderGroup) => void;
}

const buildComputeOptions = (
  meta: TslExprMeta,
  workgroupSize?: readonly [number, number, number],
): Readonly<{
  workgroupSize?: readonly [number, number, number];
  onObjectUpdates?: readonly TslObjectUpdateCallback[];
}> => {
  if (Predicate.isNotUndefined(workgroupSize) && Predicate.isNotUndefined(meta.onObjectUpdates)) {
    return { workgroupSize, onObjectUpdates: meta.onObjectUpdates };
  }
  if (Predicate.isNotUndefined(workgroupSize)) {
    return { workgroupSize };
  }
  if (Predicate.isNotUndefined(meta.onObjectUpdates)) {
    return { onObjectUpdates: meta.onObjectUpdates };
  }
  return {};
};

const bindVar = <TTag extends TslTypeTag>(
  expr: Expr<TTag>,
  wrap: FluentWrap,
  name?: string,
): TslExpr<TTag> => {
  hoistExprDependencies(expr);
  return wrap(exprOf(expr.type, recordVarBinding(expr.ast, expr.type, name)));
};

const makeVarAndAssignPart = <TTag extends TslTypeTag>(
  expr: Expr<TTag>,
  wrap: FluentWrap,
  meta: TslExprMeta,
): Pick<
  TslLogicAndStateMethods<TTag>,
  | "toVar"
  | "toConst"
  | "toStack"
  | "assign"
  | "addAssign"
  | "subAssign"
  | "mulAssign"
  | "element"
  | "setGroup"
  | "compute"
> => ({
  toVar: (name) => bindVar(expr, wrap, name),
  toConst: (name) => bindVar(expr, wrap, name),
  toStack: (name) => bindVar(expr, wrap, name),
  assign: (value): TslExpr<TTag> => {
    const coerced = coerceAst(value, expr.type);
    recordAssignment(expr.ast, splatAst(coerced, expr.type));
    return wrap(expr);
  },
  addAssign: (value): TslExpr<TTag> => {
    recordAssignment(expr.ast, buildBinaryExpr("add", expr, value).ast);
    return wrap(expr);
  },
  subAssign: (value): TslExpr<TTag> => {
    recordAssignment(expr.ast, buildBinaryExpr("sub", expr, value).ast);
    return wrap(expr);
  },
  mulAssign: (value): TslExpr<TTag> => {
    recordAssignment(expr.ast, buildBinaryExpr("mul", expr, value).ast);
    return wrap(expr);
  },
  element: (idx) => wrap(buildElementExpr(expr, idx)),
  setGroup: (group): TslExpr<TTag> => {
    if (Predicate.isNotUndefined(meta.onSetGroup)) {
      meta.onSetGroup(group);
    }
    return wrap(expr);
  },
  compute: (dispatchSize, workgroupSize) =>
    makeComputeNode(meta.statements ?? [], dispatchSize, buildComputeOptions(meta, workgroupSize)),
});

const makeTexturePart = <TTag extends TslTypeTag>(
  expr: Expr<TTag>,
  wrap: FluentWrap,
): Pick<
  TslLogicAndStateMethods<TTag>,
  "sample" | "load" | "level" | "grad" | "gather" | "depth" | "compare"
> => ({
  sample: (uv) => wrap(buildSampleExpr(expr, uv)),
  load: (coord, lod) => wrap(buildLoadExpr(expr, coord, lod)),
  level: (lod) => wrap(buildLevelExpr(expr, lod)),
  grad: (ddx, ddy) => wrap(buildGradExpr(expr, ddx, ddy)),
  gather: (component) => wrap(buildGatherExpr(expr, component)),
  depth: (layer) => wrap(buildDepthExpr(expr, layer)),
  compare: (refDepth) => wrap(buildCompareExpr(expr, refDepth)),
});

const metaFields = (
  meta: TslExprMeta,
): Readonly<{
  statements?: readonly TslStatement[];
  onObjectUpdates?: readonly TslObjectUpdateCallback[];
}> => {
  if (Predicate.isNotUndefined(meta.statements) && Predicate.isNotUndefined(meta.onObjectUpdates)) {
    return { statements: meta.statements, onObjectUpdates: meta.onObjectUpdates };
  }
  if (Predicate.isNotUndefined(meta.statements)) {
    return { statements: meta.statements };
  }
  if (Predicate.isNotUndefined(meta.onObjectUpdates)) {
    return { onObjectUpdates: meta.onObjectUpdates };
  }
  return {};
};

const makeCoreParts = <TTag extends TslTypeTag>(
  expr: Expr<TTag>,
  wrap: FluentWrap,
  meta: TslExprMeta,
): Expr<TTag> &
  TslMathMethods<TTag> &
  TslLogicAndStateMethods<TTag> &
  Readonly<{
    swizzle: (mask: string) => TslExpr<TslTypeTag>;
    statements?: readonly TslStatement[];
    onObjectUpdates?: readonly TslObjectUpdateCallback[];
  }> => ({
  type: expr.type,
  ast: expr.ast,
  ...makeBinaryMathPart(expr, wrap),
  ...makeInterpolatePart(expr, wrap),
  ...makeUnaryMathPart(expr, wrap),
  ...makeVectorMathPart(expr, wrap),
  ...makeLogicPart(expr, wrap),
  ...makeVarAndAssignPart(expr, wrap, meta),
  ...makeTexturePart(expr, wrap),
  swizzle: (mask: string): TslExpr<TslTypeTag> => wrap(buildSwizzleExpr(expr, mask)),
  ...metaFields(meta),
});

const isFluentExpr = <TTag extends TslTypeTag>(val: Expr<TTag>): val is TslExpr<TTag> =>
  "x" in val && "xy" in val && "xyz" in val && "rgba" in val;

export const createFluentExpr = <TTag extends TslTypeTag>(
  expr: Expr<TTag>,
  meta: TslExprMeta = {},
): TslExpr<TTag> => {
  const carried: Expr<TTag> = { ...expr, ...metaFields(meta) };
  const core = makeCoreParts(carried, createFluentExpr, meta);
  Object.defineProperties(core, collectSwizzleDescriptors(carried, createFluentExpr));
  if (isFluentExpr(core)) {
    return core;
  }
  throw new Error("Failed to attach fluent swizzle descriptors.");
};

export const tslExpr = <TTag extends TslTypeTag>(expr: Expr<TTag>): TslExpr<TTag> =>
  createFluentExpr(expr);
