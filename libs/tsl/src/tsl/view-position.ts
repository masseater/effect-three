import { ONE, TWO, ZERO } from "@effect-three/core/numbers";

import type { TslInput } from "./coerce.ts";
import { tslFloat, tslIVec2, tslMat4, tslVec2, tslVec3, tslVec4 } from "./constructors.ts";
import type { TslExpr, Vec3Expr } from "./fluent-types.ts";
import { tslAbs, tslCross, tslNormalize, tslSelect } from "./math-fluent.ts";
import { tslOneMinus } from "./math-functions.ts";
import { tslTextureSize } from "./resources.ts";
import { tslFn } from "./scope.ts";

/** @hime5 effect-three.tsl.view-position.depth-source */
export interface DepthTextureSource {
  readonly load: (texel: TslInput) => TslExpr<"vec4">;
}

/** @hime5 effect-three.tsl.view-position.axis-direction */
type AxisDirection = Readonly<{ x: number; y: number }>;

export const tslGetViewPosition = (
  screenPosition: TslInput,
  depth: TslInput,
  projectionMatrixInverse: TslInput,
): Vec3Expr => {
  const screen = tslVec2(screenPosition);
  const flat = tslVec2(screen.x, tslOneMinus(screen.y)).mul(TWO).sub(ONE);
  const clip = tslVec4(flat, depth, ONE);
  const view = tslVec4(tslMat4(projectionMatrixInverse).mul(clip));
  return tslVec3(view.xyz.div(view.ww));
};

/** @hime5 effect-three.tsl.view-position.depth-probe */
interface DepthProbe {
  readonly depthAt: (way: AxisDirection, steps: number) => TslExpr<"float">;
  readonly viewAt: (way: AxisDirection, depth: TslInput) => Vec3Expr;
  readonly center: TslExpr<"float">;
}

const probeDepth = (
  uv: TslInput,
  depthTexture: DepthTextureSource,
  projectionMatrixInverse: TslInput,
): DepthProbe => {
  const coord = tslVec2(uv).toConst();
  const size = tslVec2(tslTextureSize(depthTexture)).toConst();
  const texel = tslIVec2(coord.mul(size)).toConst();
  const depthAt: DepthProbe["depthAt"] = (way, steps) => {
    const spot = texel.add(tslIVec2(way.x * steps, way.y * steps));
    return tslFloat(depthTexture.load(spot).x).toConst();
  };
  return {
    depthAt,
    viewAt: (way, depth): Vec3Expr => {
      const shift = tslVec2(way.x, way.y).div(size);
      return tslGetViewPosition(coord.add(shift), depth, projectionMatrixInverse);
    },
    center: depthAt({ x: ZERO, y: ZERO }, ZERO),
  };
};

const readSlope = (
  probe: DepthProbe,
  origin: Vec3Expr,
  sides: Readonly<{ back: AxisDirection; ahead: AxisDirection }>,
): Vec3Expr => {
  const { back, ahead } = sides;
  const { depthAt, viewAt, center } = probe;
  const backDepth = depthAt(back, ONE);
  const aheadDepth = depthAt(ahead, ONE);
  const backError = backDepth.mul(TWO).sub(depthAt(back, TWO)).sub(center);
  const aheadError = aheadDepth.mul(TWO).sub(depthAt(ahead, TWO)).sub(center);
  const isBackFlatter = tslAbs(backError).lessThan(tslAbs(aheadError));
  const fromBack = origin.sub(viewAt(back, backDepth));
  const toAhead = viewAt(ahead, aheadDepth).sub(origin);
  return tslVec3(tslSelect(isBackFlatter, fromBack, toAhead));
};

export const tslGetNormalFromDepth = (
  uv: TslInput,
  depthTexture: DepthTextureSource,
  projectionMatrixInverse: TslInput,
): Vec3Expr => {
  const normal = tslFn(() => {
    const probe = probeDepth(uv, depthTexture, projectionMatrixInverse);
    const origin = probe.viewAt({ x: ZERO, y: ZERO }, probe.center).toConst();
    const across = readSlope(probe, origin, {
      back: { x: -ONE, y: ZERO },
      ahead: { x: ONE, y: ZERO },
    });
    const upward = readSlope(probe, origin, {
      back: { x: ZERO, y: ONE },
      ahead: { x: ZERO, y: -ONE },
    });
    return tslNormalize(tslCross(across, upward));
  });
  return tslVec3(normal());
};
