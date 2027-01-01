import { ONE } from "@effect-three/core/numbers";

import {
  tslCameraViewMatrix,
  tslLightPosition,
  tslLightShadowMatrix,
  tslLightTargetPosition,
  tslPositionWorld,
} from "./builtins.ts";
import type { TslInput } from "./coerce.ts";
import { tslVec3, tslVec4 } from "./constructors.ts";
import type { TslExpr } from "./fluent-types.ts";

export const tslLightViewPosition = (light: unknown): TslExpr<"vec3"> => {
  const place = tslVec4(tslLightPosition(light), ONE);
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
  const place = tslVec4(tslVec3(position), ONE);
  const coord = tslVec4(tslLightShadowMatrix(light).mul(place)).toVar();
  return tslVec3(coord.xyz.div(coord.ww));
};
