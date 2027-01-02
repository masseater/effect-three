import { WHOLE } from "@effect-three/numbers";

import type { TslInput } from "#/tsl/coerce.ts";
import { tslVec3, tslVec4 } from "#/tsl/constructors.ts";
import type { TslExpr } from "#/tsl/fluent/index.ts";
import {
  tslCameraViewMatrix,
  tslLightPosition,
  tslLightShadowMatrix,
  tslLightTargetPosition,
  tslPositionWorld,
} from "#/tsl/resources/index.ts";

export const tslLightViewPosition = (light: unknown): TslExpr<"vec3"> => {
  const place = tslVec4(tslLightPosition(light), WHOLE);
  return tslVec3(tslCameraViewMatrix().mul(place).xyz);
};

export const tslLightTargetDirection = (light: unknown): TslExpr<"vec3"> => {
  const away = tslLightPosition(light).sub(tslLightTargetPosition(light));
  return tslVec3(tslCameraViewMatrix().transformDirection(away));
};

export const tslLightProjectionUv = (
  light: unknown,
  position: TslInput = tslPositionWorld(),
): TslExpr<"vec3"> => {
  const place = tslVec4(tslVec3(position), WHOLE);
  const coord = tslVec4(tslLightShadowMatrix(light).mul(place)).toVar();
  return tslVec3(coord.xyz.div(coord.ww));
};
