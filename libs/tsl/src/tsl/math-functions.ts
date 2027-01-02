import {
  MIDPOINT,
  NOTHING,
  TWO_PI,
  VEC3_SIZE,
  WHOLE,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";

import type { TslUnaryOp } from "./ast.ts";
import type { TslInput } from "./coerce.ts";
import { ensureFluent, tslFloat, tslVec3, tslVec4 } from "./constructors.ts";
import type { TslTypeTag } from "./contract.ts";
import { buildUnaryExpr, tslExpr } from "./fluent/index.ts";
import type { TslExpr } from "./fluent/index.ts";
import {
  tslAbs,
  tslClamp,
  tslDot,
  tslMix,
  tslNormalize,
  tslPow,
  tslSign,
  tslSmoothstep,
  tslStep,
} from "./math-fluent.ts";

/** @hime5 effect-three.tsl.math-functions.limits */
const LIMITS = { epsilon: 1e-6, infinity: 1e6 } as const;

const unary = (kind: TslUnaryOp, input: TslInput): TslExpr<TslTypeTag> =>
  tslExpr(buildUnaryExpr(kind, ensureFluent(input)));

export const tslEpsilon = (): TslExpr<"float"> => tslFloat(LIMITS.epsilon);

export const tslInfinity = (): TslExpr<"float"> => tslFloat(LIMITS.infinity);

export const tslTwoPi = (): TslExpr<"float"> => tslFloat(TWO_PI);

export const tslHalfPi = (): TslExpr<"float"> => tslFloat(Math.PI * MIDPOINT);

export const tslTan = (val: TslInput): TslExpr<TslTypeTag> => unary("tan", val);

export const tslAsin = (val: TslInput): TslExpr<TslTypeTag> => unary("asin", val);

export const tslSinh = (val: TslInput): TslExpr<TslTypeTag> => unary("sinh", val);

export const tslCosh = (val: TslInput): TslExpr<TslTypeTag> => unary("cosh", val);

export const tslAsinh = (val: TslInput): TslExpr<TslTypeTag> => unary("asinh", val);

export const tslAcosh = (val: TslInput): TslExpr<TslTypeTag> => unary("acosh", val);

export const tslAtanh = (val: TslInput): TslExpr<TslTypeTag> => unary("atanh", val);

export const tslLog = (val: TslInput): TslExpr<TslTypeTag> => unary("log", val);

export const tslCeil = (val: TslInput): TslExpr<TslTypeTag> => unary("ceil", val);

export const tslRound = (val: TslInput): TslExpr<TslTypeTag> => unary("round", val);

export const tslTrunc = (val: TslInput): TslExpr<TslTypeTag> => unary("trunc", val);

export const tslDegrees = (val: TslInput): TslExpr<TslTypeTag> => unary("degrees", val);

export const tslRadians = (val: TslInput): TslExpr<TslTypeTag> => unary("radians", val);

export const tslNegate = (val: TslInput): TslExpr<TslTypeTag> => unary("neg", val);

export const tslOneMinus = (val: TslInput): TslExpr<TslTypeTag> => ensureFluent(val).oneMinus();

export const tslReciprocal = (val: TslInput): TslExpr<TslTypeTag> => ensureFluent(val).reciprocal();

export const tslSaturate = (val: TslInput): TslExpr<TslTypeTag> => tslClamp(val, NOTHING, WHOLE);

export const tslPow2 = (val: TslInput): TslExpr<TslTypeTag> => ensureFluent(val).mul(val);

export const tslPow3 = (val: TslInput): TslExpr<TslTypeTag> => tslPow2(val).mul(val);

export const tslPow4 = (val: TslInput): TslExpr<TslTypeTag> => tslPow3(val).mul(val);

export const tslCbrt = (val: TslInput): TslExpr<TslTypeTag> =>
  tslSign(val).mul(tslPow(tslAbs(val), WHOLE / VEC3_SIZE));

export const tslLengthSq = (val: TslInput): TslExpr<"float"> => tslDot(val, val);

export const tslDifference = (left: TslInput, right: TslInput): TslExpr<TslTypeTag> =>
  tslAbs(ensureFluent(left).sub(right));

export const tslFaceForward = (
  normal: TslInput,
  incident: TslInput,
  reference: TslInput,
): TslExpr<TslTypeTag> => {
  const facing = tslDot(reference, incident).lessThan(NOTHING);
  return facing.select(normal, tslNegate(normal));
};

export const tslMixElement = (
  alpha: TslInput,
  first: TslInput,
  second: TslInput,
): TslExpr<TslTypeTag> => tslMix(first, second, alpha);

export const tslSmoothstepElement = (
  val: TslInput,
  low: TslInput,
  high: TslInput,
): TslExpr<TslTypeTag> => tslSmoothstep(low, high, val);

export const tslStepElement = (val: TslInput, edge: TslInput): TslExpr<TslTypeTag> =>
  tslStep(edge, val);

export const tslNotEqual = (left: TslInput, right: TslInput): TslExpr<"bool"> =>
  ensureFluent(left).notEqual(right);

export const tslLessThan = (left: TslInput, right: TslInput): TslExpr<"bool"> =>
  ensureFluent(left).lessThan(right);

export const tslLessThanEqual = (left: TslInput, right: TslInput): TslExpr<"bool"> =>
  ensureFluent(left).lessThanEqual(right);

export const tslGreaterThan = (left: TslInput, right: TslInput): TslExpr<"bool"> =>
  ensureFluent(left).greaterThan(right);

export const tslGreaterThanEqual = (left: TslInput, right: TslInput): TslExpr<"bool"> =>
  ensureFluent(left).greaterThanEqual(right);

export const tslTransformDirection = (
  direction: TslInput,
  matrix: TslExpr<"mat4">,
): TslExpr<"vec3"> => matrix.transformDirection(direction);

export const tslTransformNormalByViewMatrix = (
  normal: TslInput,
  viewMatrix: TslExpr<"mat4">,
): TslExpr<"vec3"> => viewMatrix.transformDirection(normal);

export const tslTransformNormalByInverseViewMatrix = (
  normal: TslInput,
  viewMatrix: TslExpr<"mat4">,
): TslExpr<"vec3"> => {
  const direction = tslVec4(normal, NOTHING);
  const rotated = tslVec3(
    tslDot(direction, viewMatrix.element(X_OFFSET)),
    tslDot(direction, viewMatrix.element(Y_OFFSET)),
    tslDot(direction, viewMatrix.element(Z_OFFSET)),
  );
  return tslVec3(tslNormalize(rotated));
};
