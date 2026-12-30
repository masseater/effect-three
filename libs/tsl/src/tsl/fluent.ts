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
  attachExprDeps,
  extractExprDeps,
  hasActiveScope,
  hoistExprDependencies,
  makeComputeNode,
  recordAssignment,
  recordVarBinding,
  retagExpr,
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
      deps: [expr, low, high],
    });
    return wrap(retagExpr(expr.type, built));
  },
  mix: (first, second): TslExpr<TslTypeTag> => {
    hoistExprDependencies(expr);
    const pair = coercePairAst(first, second);
    const built = buildTernaryExpr("mix", pair.first, {
      second: pair.second,
      third: expr.ast,
      deps: [first, second, expr],
    });
    return wrap(built);
  },
  step: (edge): TslExpr<TTag> => {
    hoistExprDependencies(expr);
    const edgeAst = coerceAst(edge, expr.type);
    const edgeExpr = attachExprDeps(exprOf(astTypeOf(edgeAst), edgeAst), [edge]);
    const built = buildBinaryExpr("step", edgeExpr, expr);
    return wrap(retagExpr(expr.type, built));
  },
  smoothstep: (edge0, edge1): TslExpr<TTag> => {
    hoistExprDependencies(expr);
    const built = buildTernaryExpr("smoothstep", coerceAst(edge0, expr.type), {
      second: coerceAst(edge1, expr.type),
      third: expr.ast,
      deps: [edge0, edge1, expr],
    });
    return wrap(retagExpr(expr.type, built));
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
    return wrap(retagExpr(expr.type, buildBinaryExpr("atan2", expr, rhs)));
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
  reflect: (normal): TslExpr<TTag> =>
    wrap(retagExpr(expr.type, buildBinaryExpr("reflect", expr, normal))),
  refract: (normal, eta): TslExpr<TTag> => {
    hoistExprDependencies(expr);
    const built = buildTernaryExpr("refract", expr.ast, {
      second: coerceAst(normal, expr.type),
      third: coerceAst(eta, "float"),
      deps: [expr, normal, eta],
    });
    return wrap(retagExpr(expr.type, built));
  },
  distance: (other): TslExpr<"float"> =>
    wrap(retagExpr("float", buildBinaryExpr("distance", expr, other))),
  transformDirection: (other) => wrap(buildTransformDirectionExpr(expr, other)),
  dot: (other): TslExpr<"float"> => wrap(retagExpr("float", buildBinaryExpr("dot", expr, other))),
  cross: (other): TslExpr<"vec3"> => wrap(retagExpr("vec3", buildBinaryExpr("cross", expr, other))),
  normalize: () => wrap(buildUnaryExpr("normalize", expr)),
  length: (): TslExpr<"float"> => {
    hoistExprDependencies(expr);
    return wrap(
      attachExprDeps(
        exprOf("float", { op: "unary", type: "float", kind: "length", arg: expr.ast }),
        [expr],
      ),
    );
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
  equal: (rhs) => wrap(retagExpr("bool", buildBinaryExpr("eq", expr, rhs))),
  notEqual: (rhs) => wrap(retagExpr("bool", buildBinaryExpr("neq", expr, rhs))),
  lessThan: (rhs) => wrap(retagExpr("bool", buildBinaryExpr("lt", expr, rhs))),
  lessThanEqual: (rhs) => wrap(retagExpr("bool", buildBinaryExpr("lte", expr, rhs))),
  greaterThan: (rhs) => wrap(retagExpr("bool", buildBinaryExpr("gt", expr, rhs))),
  greaterThanEqual: (rhs) => wrap(retagExpr("bool", buildBinaryExpr("gte", expr, rhs))),
  and: (rhs) => wrap(retagExpr("bool", buildBinaryExpr("and", expr, rhs))),
  or: (rhs) => wrap(retagExpr("bool", buildBinaryExpr("or", expr, rhs))),
  not: (): TslExpr<"bool"> => {
    hoistExprDependencies(expr);
    return wrap(
      attachExprDeps(exprOf("bool", { op: "unary", type: "bool", kind: "not", arg: expr.ast }), [
        expr,
      ]),
    );
  },
  select: (whenTrue, whenFalse) => wrap(buildSelectExpr(expr, whenTrue, whenFalse)),
  bitAnd: (rhs) => wrap(retagExpr(expr.type, buildBinaryExpr("bitAnd", expr, rhs))),
  bitOr: (rhs) => wrap(retagExpr(expr.type, buildBinaryExpr("bitOr", expr, rhs))),
  bitXor: (rhs) => wrap(retagExpr(expr.type, buildBinaryExpr("bitXor", expr, rhs))),
  shiftRight: (bits) => wrap(retagExpr(expr.type, buildBinaryExpr("shr", expr, bits))),
  shiftLeft: (bits) => wrap(retagExpr(expr.type, buildBinaryExpr("shl", expr, bits))),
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
  const boundAst = recordVarBinding(expr.ast, expr.type, name);
  return wrap(attachExprDeps(exprOf(expr.type, boundAst), [expr]));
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

const combineMetaDeps = (
  statements: readonly TslStatement[] | undefined,
  onObjectUpdates: readonly TslObjectUpdateCallback[] | undefined,
): TslExprMeta => {
  if (Predicate.isNotUndefined(statements) && Predicate.isNotUndefined(onObjectUpdates)) {
    return { statements, onObjectUpdates };
  }
  if (Predicate.isNotUndefined(statements)) {
    return { statements };
  }
  if (Predicate.isNotUndefined(onObjectUpdates)) {
    return { onObjectUpdates };
  }
  return {};
};

const resolveFluentMeta = (expr: Expr<TslTypeTag>, meta: TslExprMeta): TslExprMeta => {
  if (hasActiveScope()) {
    return meta;
  }
  const inherited = extractExprDeps(expr);
  const merged = combineMetaDeps(
    meta.statements ?? inherited.statements,
    meta.onObjectUpdates ?? inherited.onObjectUpdates,
  );
  if (Predicate.isNotUndefined(meta.onSetGroup)) {
    return { ...merged, onSetGroup: meta.onSetGroup };
  }
  return merged;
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
  const resolvedMeta = resolveFluentMeta(expr, meta);
  const carried: Expr<TTag> = { type: expr.type, ast: expr.ast, ...metaFields(resolvedMeta) };
  const core = makeCoreParts(carried, createFluentExpr, resolvedMeta);
  Object.defineProperties(core, collectSwizzleDescriptors(carried, createFluentExpr));
  if (isFluentExpr(core)) {
    return core;
  }
  throw new Error("Failed to attach fluent swizzle descriptors.");
};

export const tslExpr = <TTag extends TslTypeTag>(expr: Expr<TTag>): TslExpr<TTag> =>
  createFluentExpr(expr);
