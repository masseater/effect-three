import { NOTHING } from "@effect-three/numbers";

import type { TslInput } from "#/tsl/coerce.ts";
import { tslFloat, tslVec3, tslVec4 } from "#/tsl/constructors.ts";
import type { TslExpr, Vec4Expr } from "#/tsl/fluent/index.ts";
import { tslExp, tslMax, tslMix, tslSmoothstep } from "#/tsl/math-fluent.ts";
import { tslOutput, tslPositionView, tslPositionWorld } from "#/tsl/resources/index.ts";

const viewDistance = (): TslExpr<"float"> => tslFloat(tslPositionView().zz.negate());

const thickenedBy = (amount: TslInput): TslExpr<"float"> => {
  const squared = tslFloat(amount).mul(amount);
  return tslFloat(tslExp(squared.negate()).oneMinus());
};

export const tslRangeFogFactor = (near: TslInput, far: TslInput): TslExpr<"float"> =>
  tslFloat(tslSmoothstep(near, far, viewDistance()));

export const tslDensityFogFactor = (density: TslInput): TslExpr<"float"> =>
  thickenedBy(tslFloat(density).mul(viewDistance()));

export const tslExponentialHeightFogFactor = (
  density: TslInput,
  height: TslInput,
): TslExpr<"float"> => {
  const depth = tslFloat(height).sub(tslPositionWorld().y);
  const below = tslFloat(tslMax(depth, NOTHING));
  return thickenedBy(below.mul(viewDistance()).mul(density));
};

export const tslFog = (color: TslInput, factor: TslInput): Vec4Expr => {
  const surface = tslOutput();
  const mixed = tslMix(surface.xyz, tslVec3(color), tslFloat(factor));
  return tslVec4(mixed, surface.ww);
};
