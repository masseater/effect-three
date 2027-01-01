import { HALF, ONE, ZERO } from "@effect-three/core/numbers";
import { mat4Multiply } from "@effect-three/math/math";
import { Predicate } from "effect";

import type { CameraInput, CameraState, Mat4 } from "#/types.ts";

/** @hime5 effect-three.camera.clip-gl-to-gpu */
const CLIP_GL_TO_GPU: Mat4 = [
  ONE,
  ZERO,
  ZERO,
  ZERO,
  ZERO,
  ONE,
  ZERO,
  ZERO,
  ZERO,
  ZERO,
  HALF,
  ZERO,
  ZERO,
  ZERO,
  HALF,
  ONE,
];

export const isMutableCamera = (cam: CameraInput): cam is Exclude<CameraInput, CameraState> =>
  "toCameraState" in cam && Predicate.isFunction(cam.toCameraState);

export const readCameraState = (camera: CameraInput): CameraState => {
  if (isMutableCamera(camera)) {
    return camera.toCameraState();
  }
  return camera;
};

export const computeGpuProj = (camera: CameraState): Mat4 => {
  if (camera.depthMode === "webgl-neg-one-to-one") {
    return mat4Multiply(CLIP_GL_TO_GPU, camera.projectionMatrix);
  }
  return camera.projectionMatrix;
};
