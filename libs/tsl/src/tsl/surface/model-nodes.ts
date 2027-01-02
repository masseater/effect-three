import { NOTHING, WHOLE, W_OFFSET, X_OFFSET, Y_OFFSET, Z_OFFSET } from "@effect-three/numbers";

import type { TslInput } from "#/tsl/coerce.ts";
import { tslMat3, tslMat4, tslVec3, tslVec4 } from "#/tsl/constructors.ts";
import type { TslExpr, Vec3Expr, Vec4Expr } from "#/tsl/fluent/index.ts";
import { tslInverse, tslTranspose } from "#/tsl/functions/index.ts";
import { tslLength, tslNormalize } from "#/tsl/math-fluent.ts";
import { tslTransformDirection, tslTransformNormalByViewMatrix } from "#/tsl/math-functions.ts";
import {
  tslCameraProjectionMatrix,
  tslCameraViewMatrix,
  tslModelNormalMatrix,
  tslModelViewProjection,
  tslModelWorldMatrix,
  tslPositionLocal,
  tslScreenSize,
  tslVarying,
} from "#/tsl/resources/index.ts";

const modelAxis = (index: number): Vec3Expr => tslVec3(tslModelWorldMatrix().element(index).xyz);

export const tslModelPosition = (): Vec3Expr => modelAxis(W_OFFSET);

export const tslModelScale = (): Vec3Expr =>
  tslVec3(
    tslLength(modelAxis(X_OFFSET)),
    tslLength(modelAxis(Y_OFFSET)),
    tslLength(modelAxis(Z_OFFSET)),
  );

export const tslModelDirection = (): Vec3Expr => tslVec3(tslNormalize(modelAxis(Z_OFFSET)));

export const tslModelViewPosition = (): Vec3Expr => {
  const place = tslVec4(tslModelPosition(), WHOLE);
  return tslVec3(tslCameraViewMatrix().mul(place).xyz);
};

export const tslModelViewMatrix = (): TslExpr<"mat4"> =>
  tslMat4(tslCameraViewMatrix().mul(tslModelWorldMatrix()));

export const tslModelWorldMatrixInverse = (): TslExpr<"mat4"> =>
  tslMat4(tslInverse(tslModelWorldMatrix()));

export const tslCameraProjectionMatrixInverse = (): TslExpr<"mat4"> =>
  tslMat4(tslInverse(tslCameraProjectionMatrix()));

export const tslCameraNormalMatrix = (): TslExpr<"mat3"> => tslMat3();

export const tslCameraViewport = (): Vec4Expr => tslVec4(NOTHING, NOTHING, tslScreenSize());

export const tslClipSpace = (): Vec4Expr => tslVarying(tslModelViewProjection(), "v_clipSpace");

export const tslPositionWorldDirection = (): Vec3Expr => {
  const along = tslTransformDirection(tslPositionLocal(), tslModelWorldMatrix());
  return tslVec3(tslNormalize(tslVarying(along, "v_positionWorldDirection")));
};

const upperLeft = (matrix: TslExpr<"mat4">): TslExpr<"mat3"> =>
  tslMat3(
    tslVec3(matrix.element(X_OFFSET).xyz),
    tslVec3(matrix.element(Y_OFFSET).xyz),
    tslVec3(matrix.element(Z_OFFSET).xyz),
  );

export const tslTransformNormal = (
  normal: TslInput,
  matrix: TslExpr<"mat4"> = tslModelWorldMatrix(),
): Vec3Expr => {
  const turn = tslTranspose(tslInverse(upperLeft(matrix)));
  const turned = turn.mul(tslVec3(normal));
  return tslVec3(tslNormalize(turned));
};

export const tslTransformNormalToView = (normal: TslInput): Vec3Expr =>
  tslTransformNormalByViewMatrix(
    tslModelNormalMatrix().mul(tslVec3(normal)),
    tslCameraViewMatrix(),
  );
