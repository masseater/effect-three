import { ONE, ZERO } from "@effect-three/numbers";
import { Predicate } from "effect";

import { tslFaceDirection, tslNormalView, tslPositionView } from "./builtins.ts";
import type { TslInput } from "./coerce.ts";
import { tslFloat, tslVec2, tslVec3 } from "./constructors.ts";
import type { TslExpr, Vec3Expr } from "./fluent-types.ts";
import {
  tslAbs,
  tslCross,
  tslDFdx,
  tslDFdy,
  tslDot,
  tslNormalize,
  tslSign,
} from "./math-fluent.ts";
import { tslTexture } from "./resources.ts";
import { tslFn } from "./scope.ts";
import { tslTextureUv, tslUv } from "./texture-uv.ts";

/** @hime5 effect-three.tsl.bump-map-node.options */
interface BumpMapOptions {
  readonly scale?: TslInput;
  readonly uv?: TslInput;
  readonly normal?: TslInput;
}

const heightReader = (
  texture: unknown,
  uv: TslInput | undefined,
): ((step: (place: TslExpr<"vec2">) => TslInput) => TslExpr<"float">) => {
  if (Predicate.isUndefined(uv)) {
    const place = tslUv();
    return (step) => {
      const moved = tslTextureUv(texture, place.add(step(place)));
      return tslFloat(tslTexture(texture, moved).x).toVar();
    };
  }
  const place = tslVec2(uv);
  return (step) => {
    const moved = place.add(step(place));
    return tslFloat(tslTexture(texture, moved).x).toVar();
  };
};

const readSlope = (texture: unknown, { uv, scale = ONE }: BumpMapOptions): TslExpr<"vec2"> => {
  const heightAt = heightReader(texture, uv);
  const here = heightAt(() => ZERO);
  const along = heightAt(tslDFdx).sub(here);
  const across = heightAt(tslDFdy).sub(here);
  return tslVec2(tslVec2(along, across).mul(scale)).toVar();
};

export const tslBumpMap = (texture: unknown, options: BumpMapOptions = {}): Vec3Expr => {
  const bend = tslFn(() => {
    const facing = tslVec3(options.normal ?? tslNormalView()).toVar();
    const slope = readSlope(texture, options);
    const position = tslPositionView();
    const sigmaX = tslNormalize(tslDFdx(position)).toVar();
    const sigmaY = tslNormalize(tslDFdy(position)).toVar();
    const perpY = tslCross(sigmaY, facing).toVar();
    const perpX = tslCross(facing, sigmaX).toVar();
    const area = tslFloat(tslDot(sigmaX, perpY).mul(tslFaceDirection())).toVar();
    const climb = perpY.mul(slope.x).add(perpX.mul(slope.y)).mul(tslSign(area));
    return tslNormalize(tslAbs(area).mul(facing).sub(climb));
  });
  return tslVec3(bend());
};
