import { TWICE, WHOLE, X_OFFSET, Y_OFFSET, Z_OFFSET } from "@effect-three/numbers";

import type { TslInput } from "#/tsl/coerce.ts";
import { tslFloat, tslIVec2, tslMat4, tslVec2, tslVec3, tslVec4 } from "#/tsl/constructors.ts";
import type { TslExpr, Vec3Expr } from "#/tsl/fluent/index.ts";
import { tslAbs, tslCross, tslNormalize, tslSelect } from "#/tsl/math-fluent.ts";
import { tslOneMinus } from "#/tsl/math-functions.ts";
import { tslTextureSize } from "#/tsl/resources/index.ts";
import { tslFn } from "#/tsl/scope.ts";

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
  const flat = tslVec2(screen.x, tslOneMinus(screen.y)).mul(TWICE).sub(WHOLE);
  const clip = tslVec4(flat, depth, WHOLE);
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
    center: depthAt({ x: 0, y: 0 }, X_OFFSET),
  };
};

const readSlope = (
  probe: DepthProbe,
  origin: Vec3Expr,
  sides: Readonly<{ back: AxisDirection; ahead: AxisDirection }>,
): Vec3Expr => {
  const { back, ahead } = sides;
  const { depthAt, viewAt, center } = probe;
  const backDepth = depthAt(back, Y_OFFSET);
  const aheadDepth = depthAt(ahead, Y_OFFSET);
  const backError = backDepth.mul(TWICE).sub(depthAt(back, Z_OFFSET)).sub(center);
  const aheadError = aheadDepth.mul(TWICE).sub(depthAt(ahead, Z_OFFSET)).sub(center);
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
    const origin = probe.viewAt({ x: 0, y: 0 }, probe.center).toConst();
    const across = readSlope(probe, origin, {
      back: { x: -WHOLE, y: 0 },
      ahead: { x: 1, y: 0 },
    });
    const upward = readSlope(probe, origin, {
      back: { x: 0, y: 1 },
      ahead: { x: 0, y: -WHOLE },
    });
    return tslNormalize(tslCross(across, upward));
  });
  return tslVec3(normal());
};
