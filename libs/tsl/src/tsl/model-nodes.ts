import { ONE, THREE, TWO, ZERO } from "@effect-three/numbers";

import {
  tslCameraProjectionMatrix,
  tslCameraViewMatrix,
  tslModelNormalMatrix,
  tslModelViewProjection,
  tslModelWorldMatrix,
  tslPositionLocal,
  tslScreenSize,
} from "./builtins.ts";
import type { TslInput } from "./coerce.ts";
import { tslMat3, tslMat4, tslVec3, tslVec4 } from "./constructors.ts";
import type { TslExpr, Vec3Expr, Vec4Expr } from "./fluent-types.ts";
import { tslLength, tslNormalize } from "./math-fluent.ts";
import { tslTransformDirection, tslTransformNormalByViewMatrix } from "./math-functions.ts";
import { tslInverse, tslTranspose } from "./matrix-functions.ts";
import { tslVarying } from "./resources.ts";

const modelAxis = (index: number): Vec3Expr => tslVec3(tslModelWorldMatrix().element(index).xyz);

export const tslModelPosition = (): Vec3Expr => modelAxis(THREE);

export const tslModelScale = (): Vec3Expr =>
  tslVec3(tslLength(modelAxis(ZERO)), tslLength(modelAxis(ONE)), tslLength(modelAxis(TWO)));

export const tslModelDirection = (): Vec3Expr => tslVec3(tslNormalize(modelAxis(TWO)));

export const tslModelViewPosition = (): Vec3Expr => {
  const place = tslVec4(tslModelPosition(), ONE);
  return tslVec3(tslCameraViewMatrix().mul(place).xyz);
};

export const tslModelViewMatrix = (): TslExpr<"mat4"> =>
  tslMat4(tslCameraViewMatrix().mul(tslModelWorldMatrix()));

export const tslModelWorldMatrixInverse = (): TslExpr<"mat4"> =>
  tslMat4(tslInverse(tslModelWorldMatrix()));

export const tslCameraProjectionMatrixInverse = (): TslExpr<"mat4"> =>
  tslMat4(tslInverse(tslCameraProjectionMatrix()));

export const tslCameraNormalMatrix = (): TslExpr<"mat3"> => tslMat3();

export const tslCameraViewport = (): Vec4Expr => tslVec4(ZERO, ZERO, tslScreenSize());

export const tslClipSpace = (): Vec4Expr => tslVarying(tslModelViewProjection(), "v_clipSpace");

export const tslPositionWorldDirection = (): Vec3Expr => {
  const along = tslTransformDirection(tslPositionLocal(), tslModelWorldMatrix());
  return tslVec3(tslNormalize(tslVarying(along, "v_positionWorldDirection")));
};

const upperLeft = (matrix: TslExpr<"mat4">): TslExpr<"mat3"> =>
  tslMat3(
    tslVec3(matrix.element(ZERO).xyz),
    tslVec3(matrix.element(ONE).xyz),
    tslVec3(matrix.element(TWO).xyz),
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
