import type { TslInput } from "#/tsl/coerce.ts";
import { tslMat3, tslVec2, tslVec3 } from "#/tsl/constructors.ts";
import type { TslExpr, Vec3Expr, Vec4Expr } from "#/tsl/fluent/index.ts";
import { tslCross, tslDFdx, tslDFdy, tslDot, tslNormalize } from "#/tsl/math-fluent.ts";
import { tslTransformDirection } from "#/tsl/math-functions.ts";
import {
  tslAttribute,
  tslBitangentView,
  tslCameraWorldMatrix,
  tslNormalGeometry,
  tslNormalLocal,
  tslNormalView,
  tslNormalWorld,
  tslPositionView,
  tslPositionViewDirection,
  tslTangentView,
  tslVarying,
} from "#/tsl/resources/index.ts";

export const tslTangentGeometry = (): Vec4Expr => tslAttribute("tangent", "vec4");

export const tslTangentLocal = (): Vec3Expr => tslVec3(tslTangentGeometry().xyz);

export const tslTangentWorld = (): Vec3Expr => {
  const along = tslTransformDirection(tslTangentView(), tslCameraWorldMatrix());
  return tslVec3(tslNormalize(tslVarying(along, "v_tangentWorld")));
};

const acrossTangent = (normal: Vec3Expr, tangent: Vec3Expr): Vec3Expr => {
  const across = tslCross(normal, tangent).mul(tslTangentGeometry().ww);
  return tslVec3(tslNormalize(across));
};

export const tslBitangentGeometry = (): Vec3Expr =>
  acrossTangent(tslNormalGeometry(), tslTangentLocal());

export const tslBitangentLocal = (): Vec3Expr => acrossTangent(tslNormalLocal(), tslTangentLocal());

export const tslBitangentWorld = (): Vec3Expr => acrossTangent(tslNormalWorld(), tslTangentWorld());

export const tslTbnViewMatrix = (): TslExpr<"mat3"> =>
  tslMat3(tslTangentView(), tslBitangentView(), tslNormalView());

export const tslParallaxDirection = (): Vec3Expr => {
  const toward = tslPositionViewDirection();
  return tslVec3(
    tslDot(toward, tslTangentView()),
    tslDot(toward, tslBitangentView()),
    tslDot(toward, tslNormalView()),
  );
};

export const tslParallaxUV = (uv: TslInput, scale: TslInput): TslExpr<"vec2"> => {
  const shift = tslVec2(tslParallaxDirection().xy).mul(scale);
  return tslVec2(tslVec2(uv).sub(shift));
};

export const tslNormalFlat = (): Vec3Expr => {
  const position = tslPositionView();
  const facing = tslCross(tslDFdx(position), tslDFdy(position));
  return tslVec3(tslNormalize(facing));
};
