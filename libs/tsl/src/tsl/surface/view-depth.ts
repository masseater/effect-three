import type { TslInput } from "#/tsl/coerce.ts";
import { tslFloat } from "#/tsl/constructors.ts";
import type { TslExpr } from "#/tsl/fluent/index.ts";
import { tslExp, tslLog2, tslMax } from "#/tsl/math-fluent.ts";
import { tslEpsilon, tslLog, tslNegate } from "#/tsl/math-functions.ts";

/** @hime5 effect-three.tsl.view-depth.range */
export interface TslDepthRange {
  readonly near: TslInput;
  readonly far: TslInput;
}

/** @hime5 effect-three.tsl.view-depth.mode */
export interface TslDepthMode {
  readonly projection?: "perspective" | "orthographic";
  readonly buffer?: "standard" | "reversed" | "logarithmic";
}

/** @hime5 effect-three.tsl.view-depth.range-exprs */
interface RangeExprs {
  readonly near: TslExpr<"float">;
  readonly far: TslExpr<"float">;
}

const rangeExprs = (range: TslDepthRange): RangeExprs => ({
  near: tslFloat(range.near),
  far: tslFloat(range.far),
});

export const tslViewZToOrthographicDepth = (
  viewZ: TslInput,
  range: TslDepthRange,
): TslExpr<"float"> => {
  const { near, far } = rangeExprs(range);
  return tslFloat(tslFloat(viewZ).add(near).div(near.sub(far)));
};

export const tslViewZToReversedOrthographicDepth = (
  viewZ: TslInput,
  range: TslDepthRange,
): TslExpr<"float"> => {
  const { near, far } = rangeExprs(range);
  return tslFloat(tslFloat(viewZ).add(far).div(far.sub(near)));
};

export const tslViewZToPerspectiveDepth = (
  viewZ: TslInput,
  range: TslDepthRange,
): TslExpr<"float"> => {
  const { near, far } = rangeExprs(range);
  return tslFloat(near.add(viewZ).mul(far).div(far.sub(near).mul(viewZ)));
};

export const tslViewZToReversedPerspectiveDepth = (
  viewZ: TslInput,
  range: TslDepthRange,
): TslExpr<"float"> => {
  const { near, far } = rangeExprs(range);
  const distance = tslFloat(viewZ);
  const scaled = distance.mul(near.sub(far));
  return tslFloat(near.mul(distance.add(far)).div(scaled));
};

export const tslViewZToLogarithmicDepth = (
  viewZ: TslInput,
  range: TslDepthRange,
): TslExpr<"float"> => {
  const near = tslMax(tslFloat(range.near), tslEpsilon());
  const distance = tslNegate(tslFloat(viewZ));
  const span = tslLog2(tslFloat(range.far).div(near));
  return tslFloat(tslLog2(distance.div(near)).div(span));
};

export const tslLogarithmicDepthToViewZ = (
  depth: TslInput,
  range: TslDepthRange,
): TslExpr<"float"> => {
  const { near, far } = rangeExprs(range);
  const exponent = tslFloat(depth).mul(tslLog(far.div(near)));
  const distance = tslExp(exponent).mul(near);
  return tslFloat(tslNegate(distance));
};

export const tslOrthographicDepthToViewZ = (
  depth: TslInput,
  range: TslDepthRange,
  mode: TslDepthMode = {},
): TslExpr<"float"> => {
  const { near, far } = rangeExprs(range);
  if (mode.buffer === "reversed") {
    return tslFloat(far.sub(near).mul(depth).sub(far));
  }
  return tslFloat(near.sub(far).mul(depth).sub(near));
};

export const tslPerspectiveDepthToViewZ = (
  depth: TslInput,
  range: TslDepthRange,
  mode: TslDepthMode = {},
): TslExpr<"float"> => {
  const { near, far } = rangeExprs(range);
  const product = near.mul(far);
  if (mode.buffer === "reversed") {
    return tslFloat(product.div(near.sub(far).mul(depth).sub(near)));
  }
  return tslFloat(product.div(far.sub(near).mul(depth).sub(far)));
};

export const tslDepthToViewZ = (
  depth: TslInput,
  range: TslDepthRange,
  mode: TslDepthMode = {},
): TslExpr<"float"> => {
  if (mode.projection === "orthographic") {
    return tslOrthographicDepthToViewZ(depth, range, mode);
  }
  if (mode.buffer === "logarithmic") {
    return tslLogarithmicDepthToViewZ(depth, range);
  }
  return tslPerspectiveDepthToViewZ(depth, range, mode);
};

export const tslProjectionDepth = (
  depth: TslInput,
  range: TslDepthRange,
  mode: TslDepthMode = {},
): TslExpr<"float"> => {
  if (mode.buffer === "logarithmic") {
    return tslViewZToPerspectiveDepth(tslLogarithmicDepthToViewZ(depth, range), range);
  }
  return tslFloat(depth);
};
