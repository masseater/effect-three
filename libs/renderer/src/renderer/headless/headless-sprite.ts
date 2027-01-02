import {
  mat4Compose,
  mat4Multiply,
  quatIdentity,
  vec3,
  vec3ApplyMat4,
  vec3Length,
} from "@effect-three/math/math";
import {
  COLUMN_W_ROW_W,
  COLUMN_W_ROW_X,
  COLUMN_W_ROW_Y,
  COLUMN_W_ROW_Z,
  MIDPOINT,
  NOTHING,
  WHOLE,
} from "@effect-three/numbers";

import { SPRITE_CENTER } from "#/renderer/scene-input/index.ts";
import type { SceneDrawItem } from "#/renderer/scene-input/index.ts";
import type { CameraState, Mat4 } from "#/types.ts";

const spriteScale = (
  { material, modelMatrix }: SceneDrawItem,
  { projectionMatrix }: CameraState,
  depth: number,
): Parameters<typeof mat4Compose>[2] => {
  const [xx, xy, xz, , yx, yy, yz] = modelMatrix;
  let reach = 1;
  if (!material.sizeAttenuation && projectionMatrix[COLUMN_W_ROW_W] === NOTHING) {
    reach = depth;
  }
  return vec3(vec3Length(vec3(xx, xy, xz)) * reach, vec3Length(vec3(yx, yy, yz)) * reach, WHOLE);
};

const turnAbout = (angle: number): Parameters<typeof mat4Compose>[1] => ({
  ...quatIdentity(),
  zz: Math.sin(angle * MIDPOINT),
  ww: Math.cos(angle * MIDPOINT),
});

const spriteModel = (item: SceneDrawItem, camera: CameraState): Mat4 => {
  const { center = SPRITE_CENTER, material, modelMatrix } = item;
  const origin = vec3ApplyMat4(
    vec3(modelMatrix[COLUMN_W_ROW_X], modelMatrix[COLUMN_W_ROW_Y], modelMatrix[COLUMN_W_ROW_Z]),
    camera.viewMatrix,
  );
  const scale = spriteScale(item, camera, -origin.zz);
  const still = quatIdentity();
  const shift = mat4Compose(
    vec3(MIDPOINT - center.x, MIDPOINT - center.y),
    still,
    vec3(WHOLE, WHOLE, WHOLE),
  );
  const sized = mat4Multiply(mat4Compose(vec3(), still, scale), shift);
  const turned = mat4Compose(origin, turnAbout(material.rotation), vec3(WHOLE, WHOLE, WHOLE));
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
