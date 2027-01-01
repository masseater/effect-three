import { FIFTEEN, FOURTEEN, HALF, ONE, THIRTEEN, TWELVE, ZERO } from "@effect-three/core/numbers";
import {
  mat4Compose,
  mat4Multiply,
  quatIdentity,
  vec3,
  vec3ApplyMat4,
  vec3Length,
} from "@effect-three/math/math";

import type { CameraState, Mat4 } from "#/types.ts";

import { SPRITE_CENTER } from "./scene-collect-helpers.ts";
import type { SceneDrawItem } from "./scene-collect-helpers.ts";

const spriteScale = (
  { material, modelMatrix }: SceneDrawItem,
  { projectionMatrix }: CameraState,
  depth: number,
): Parameters<typeof mat4Compose>[2] => {
  const [xx, xy, xz, , yx, yy, yz] = modelMatrix;
  let reach = ONE;
  if (!material.sizeAttenuation && projectionMatrix[FIFTEEN] === ZERO) {
    reach = depth;
  }
  return vec3(vec3Length(vec3(xx, xy, xz)) * reach, vec3Length(vec3(yx, yy, yz)) * reach, ONE);
};

const turnAbout = (angle: number): Parameters<typeof mat4Compose>[1] => ({
  ...quatIdentity(),
  zz: Math.sin(angle * HALF),
  ww: Math.cos(angle * HALF),
});

const spriteModel = (item: SceneDrawItem, camera: CameraState): Mat4 => {
  const { center = SPRITE_CENTER, material, modelMatrix } = item;
  const origin = vec3ApplyMat4(
    vec3(modelMatrix[TWELVE], modelMatrix[THIRTEEN], modelMatrix[FOURTEEN]),
    camera.viewMatrix,
  );
  const scale = spriteScale(item, camera, -origin.zz);
  const still = quatIdentity();
  const shift = mat4Compose(vec3(HALF - center.x, HALF - center.y), still, vec3(ONE, ONE, ONE));
  const sized = mat4Multiply(mat4Compose(vec3(), still, scale), shift);
  const turned = mat4Compose(origin, turnAbout(material.rotation), vec3(ONE, ONE, ONE));
  return mat4Multiply(camera.worldMatrix, mat4Multiply(turned, sized));
};

export const faceCamera =
  (camera: CameraState) =>
  (item: SceneDrawItem): SceneDrawItem => {
    if (item.material.kind !== "sprite") {
      return item;
    }
    return { ...item, modelMatrix: spriteModel(item, camera) };
  };
