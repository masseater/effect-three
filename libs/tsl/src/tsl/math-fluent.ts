import { NOTHING, STEP, X_OFFSET } from "@effect-three/numbers";
import { Predicate } from "effect";

import { exprOf } from "./ast.ts";
import type { TslBinaryOp, TslUnaryOp } from "./ast.ts";
import { coerceAst, coercePairAst } from "./coerce.ts";
import type { TslInput } from "./coerce.ts";
import { ensureFluent } from "./constructors.ts";
import type { TslTypeTag } from "./contract.ts";
import {
  buildBinaryExpr,
  buildSelectExpr,
  buildTernaryExpr,
  buildUnaryExpr,
  tslExpr,
} from "./fluent/index.ts";
import type { TslExpr } from "./fluent/index.ts";
import { attachExprDeps, retagExpr } from "./scope-state.ts";
import { astTypeOf } from "./shared.ts";

const unaryOp = (kind: TslUnaryOp, input: TslInput): TslExpr<TslTypeTag> => {
  const base = ensureFluent(input);
  return tslExpr(buildUnaryExpr(kind, base));
};

const binaryOp = (kind: TslBinaryOp, left: TslInput, right: TslInput): TslExpr<TslTypeTag> => {
  const base = ensureFluent(left);
  return tslExpr(buildBinaryExpr(kind, base, right));
};

const foldVariadic = (kind: TslBinaryOp, values: readonly TslInput[]): TslExpr<TslTypeTag> => {
  let acc = ensureFluent(values[X_OFFSET] ?? NOTHING);
  for (let idx = 1; idx < values.length; idx += STEP) {
    const next = values[idx];
    if (Predicate.isNotUndefined(next)) {
      acc = tslExpr(buildBinaryExpr(kind, acc, next));
    }
  }
  return acc;
};

export const tslAbs = (val: TslInput): TslExpr<TslTypeTag> => unaryOp("abs", val);

export const tslAcos = (val: TslInput): TslExpr<TslTypeTag> => unaryOp("acos", val);

export const tslAdd = (...vals: readonly TslInput[]): TslExpr<TslTypeTag> =>
  foldVariadic("add", vals);

export const tslAtan = (y: TslInput, x?: TslInput): TslExpr<TslTypeTag> => {
  let rhs: TslInput = 1;
  if (Predicate.isNotUndefined(x)) {
    rhs = x;
  }
  return binaryOp("atan2", y, rhs);
};

export const tslClamp = (val: TslInput, low: TslInput, high: TslInput): TslExpr<TslTypeTag> => {
  const valAst = coerceAst(val);
  const tag = astTypeOf(valAst);
  return tslExpr(
    buildTernaryExpr("clamp", valAst, {
      second: coerceAst(low, tag),
      third: coerceAst(high, tag),
      deps: [val, low, high],
    }),
  );
};

export const tslCos = (val: TslInput): TslExpr<TslTypeTag> => unaryOp("cos", val);

export const tslCross = (left: TslInput, right: TslInput): TslExpr<"vec3"> =>
  tslExpr(retagExpr("vec3", binaryOp("cross", left, right)));

export const tslDFdx = (val: TslInput): TslExpr<TslTypeTag> => unaryOp("dpdx", val);

export const tslDFdy = (val: TslInput): TslExpr<TslTypeTag> => unaryOp("dpdy", val);

export const tslDistance = (left: TslInput, right: TslInput): TslExpr<"float"> =>
  tslExpr(retagExpr("float", binaryOp("distance", left, right)));

export const tslDot = (left: TslInput, right: TslInput): TslExpr<"float"> =>
  tslExpr(retagExpr("float", binaryOp("dot", left, right)));

export const tslEqual = (left: TslInput, right: TslInput): TslExpr<"bool"> =>
  tslExpr(retagExpr("bool", binaryOp("eq", left, right)));

export const tslExp = (val: TslInput): TslExpr<TslTypeTag> => unaryOp("exp", val);

export const tslExp2 = (val: TslInput): TslExpr<TslTypeTag> => unaryOp("exp2", val);

export const tslFloor = (val: TslInput): TslExpr<TslTypeTag> => unaryOp("floor", val);

export const tslFract = (val: TslInput): TslExpr<TslTypeTag> => unaryOp("fract", val);

export const tslFwidth = (val: TslInput): TslExpr<TslTypeTag> => unaryOp("fwidth", val);

export const tslInverseSqrt = (val: TslInput): TslExpr<TslTypeTag> => unaryOp("inverseSqrt", val);

export const tslLength = (val: TslInput): TslExpr<"float"> => {
  const base = ensureFluent(val);
  return tslExpr(
    attachExprDeps(exprOf("float", { op: "unary", type: "float", kind: "length", arg: base.ast }), [
      base,
    ]),
  );
};

export const tslLog2 = (val: TslInput): TslExpr<TslTypeTag> => unaryOp("log2", val);

export const tslMax = (...vals: readonly TslInput[]): TslExpr<TslTypeTag> =>
  foldVariadic("max", vals);

export const tslMin = (...vals: readonly TslInput[]): TslExpr<TslTypeTag> =>
  foldVariadic("min", vals);

export const tslMix = (first: TslInput, second: TslInput, alpha: TslInput): TslExpr<TslTypeTag> => {
  const pair = coercePairAst(first, second);
  return tslExpr(
    buildTernaryExpr("mix", pair.first, {
      second: pair.second,
      third: coerceAst(alpha, "float"),
      deps: [first, second, alpha],
    }),
  );
};

export const tslMod = (left: TslInput, right: TslInput): TslExpr<TslTypeTag> =>
  binaryOp("mod", left, right);

export const tslNormalize = (val: TslInput): TslExpr<TslTypeTag> => unaryOp("normalize", val);

export const tslPow = (base: TslInput, exponent: TslInput): TslExpr<TslTypeTag> =>
  binaryOp("pow", base, exponent);

export const tslReflect = (incident: TslInput, normal: TslInput): TslExpr<TslTypeTag> =>
  binaryOp("reflect", incident, normal);

export const tslRefract = (
  incident: TslInput,
  normal: TslInput,
  eta: TslInput,
): TslExpr<TslTypeTag> => {
  const incAst = coerceAst(incident);
  const tag = astTypeOf(incAst);
  return tslExpr(
    buildTernaryExpr("refract", incAst, {
      second: coerceAst(normal, tag),
      third: coerceAst(eta, "float"),
      deps: [incident, normal, eta],
    }),
  );
};

export const tslSelect = (
  cond: TslInput,
  whenTrue: TslInput,
  whenFalse: TslInput,
): TslExpr<TslTypeTag> => tslExpr(buildSelectExpr(ensureFluent(cond, "bool"), whenTrue, whenFalse));

export const tslSign = (val: TslInput): TslExpr<TslTypeTag> => unaryOp("sign", val);

export const tslSin = (val: TslInput): TslExpr<TslTypeTag> => unaryOp("sin", val);

export const tslSmoothstep = (
  edge0: TslInput,
  edge1: TslInput,
  val: TslInput,
): TslExpr<TslTypeTag> => {
  const valAst = coerceAst(val);
  const tag = astTypeOf(valAst);
  return tslExpr(
    buildTernaryExpr("smoothstep", coerceAst(edge0, tag), {
      second: coerceAst(edge1, tag),
      third: valAst,
      deps: [edge0, edge1, val],
    }),
  );
};

export const tslSqrt = (val: TslInput): TslExpr<TslTypeTag> => unaryOp("sqrt", val);

export const tslStep = (edge: TslInput, val: TslInput): TslExpr<TslTypeTag> => {
  const valExpr = ensureFluent(val);
  const edgeAst = coerceAst(edge, valExpr.type);
  const edgeExpr = attachExprDeps(exprOf(astTypeOf(edgeAst), edgeAst), [edge]);
  const built = buildBinaryExpr("step", edgeExpr, valExpr);
  return tslExpr(built);
};

export const tslTanh = (val: TslInput): TslExpr<TslTypeTag> => unaryOp("tanh", val);
