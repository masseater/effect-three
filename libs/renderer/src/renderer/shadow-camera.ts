import { HALF, ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { mat4Compose, mat4Multiply, quatIdentity, radToDeg } from "@effect-three/math/math";
import { cameraLookAt, orthographicCamera, perspectiveCamera } from "@effect-three/spatial/cameras";
import { layerMaskOf } from "@effect-three/spatial/scene";

import type { CameraState, LightDescriptor, LightInput, Mat4 } from "#/types.ts";

import { normalizeLightInput } from "./targets.ts";

export { normalizeLightInput } from "./targets.ts";

/** @hime5 effect-three.renderer.shadow-camera.clip-to-texture */
const CLIP_TO_TEXTURE: Mat4 = mat4Compose({ x: HALF, y: HALF, zz: ZERO }, quatIdentity(), {
  x: HALF,
  y: HALF,
  zz: ONE,
});

const spotShadowCamera = (light: LightDescriptor): CameraState => {
  const { focus, aspect, mapSize, frustum } = light.shadow;
  let far = frustum.farPlane;
  if (light.distance > ZERO) {
    far = light.distance;
  }
  return perspectiveCamera({
    fovDegrees: radToDeg(TWO * light.angle * focus),
    aspect: (mapSize.width / mapSize.height) * aspect,
    near: frustum.nearPlane,
    far,
    position: light.position,
    depthMode: "webgpu-zero-to-one",
  });
};

export const shadowCameraOf = (light: LightDescriptor): CameraState => {
  if (light.kind === "spot") {
    return cameraLookAt(spotShadowCamera(light), light.target);
  }
  const { frustum } = light.shadow;
  const camera = orthographicCamera({
    left: frustum.minX,
    right: frustum.maxX,
    top: frustum.maxY,
    bottom: frustum.minY,
    near: frustum.nearPlane,
    far: frustum.farPlane,
    position: light.position,
    depthMode: "webgpu-zero-to-one",
  });
  return cameraLookAt(camera, light.target);
};

export const shadowProjectionOf = (camera: CameraState): Mat4 =>
  mat4Multiply(camera.projectionMatrix, camera.viewMatrix);

export const toShadowMatrix = (camera: CameraState): Mat4 =>
  mat4Multiply(CLIP_TO_TEXTURE, shadowProjectionOf(camera));

export const layerMaskFor = (viewMask: number, layer: number): number => {
  if (layer === ZERO) {
    return viewMask;
  }
  return layerMaskOf(layer);
};

export const computeLightShadowMatrix = (light: LightInput): Mat4 =>
  toShadowMatrix(shadowCameraOf(normalizeLightInput(light)));
