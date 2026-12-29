import { DEG_TO_RAD, HALF, ONE, TWO, ZERO } from "@effect-three/core/numbers";
import {
  mat4Compose,
  mat4Invert,
  mat4LookAt,
  mat4Multiply,
  orthographicWebGl,
  orthographicWebGpu,
  perspectiveWebGl,
  perspectiveWebGpu,
  quatFromRotationMatrix,
  quatIdentity,
  vec3,
} from "@effect-three/math/math";

import type { DepthMode, Mat4, Quat, Vec3 } from "#/types.ts";

/** @hime5 effect-three.cameras.default-fov */
const DEFAULT_FOV = 50;

/** @hime5 effect-three.cameras.default-near */
const DEFAULT_NEAR = 0.1;

/** @hime5 effect-three.cameras.default-far */
const DEFAULT_FAR = 2000;

/** @hime5 effect-three.cameras.default-eye-sep */
const DEFAULT_EYE_SEP = 0.064;

/** @hime5 effect-three.cameras.camera-kind */
export type CameraKind = "perspective" | "orthographic" | "array" | "cube" | "stereo";

/** @hime5 effect-three.cameras.camera-state */
export interface CameraState {
  readonly kind: CameraKind;
  readonly depthMode: DepthMode;
  readonly position: Vec3;
  readonly quaternion: Quat;
  readonly worldMatrix: Mat4;
  readonly viewMatrix: Mat4;
  readonly projectionMatrix: Mat4;
  readonly near: number;
  readonly far: number;
}

const cameraPose = (
  position: Vec3,
  quaternion: Quat,
): Readonly<{ worldMatrix: Mat4; viewMatrix: Mat4 }> => {
  const worldMatrix = mat4Compose(position, quaternion, vec3(ONE, ONE, ONE));
  return { worldMatrix, viewMatrix: mat4Invert(worldMatrix) };
};

const makeCameraFrustum = (
  options: Readonly<{
    fovDegrees?: number;
    aspect?: number;
    near?: number;
    far?: number;
    zoom?: number;
    depthMode: DepthMode;
  }>,
): Mat4 => {
  const near = options.near ?? DEFAULT_NEAR;
  const far = options.far ?? DEFAULT_FAR;
  const top =
    (near * Math.tan(DEG_TO_RAD * HALF * (options.fovDegrees ?? DEFAULT_FOV))) /
    (options.zoom ?? ONE);
  const height = TWO * top;
  const width = (options.aspect ?? ONE) * height;
  const left = -HALF * width;
  if (options.depthMode === "webgpu-zero-to-one") {
    return perspectiveWebGpu(left, left + width, top, top - height, near, far);
  }
  return perspectiveWebGl(left, left + width, top, top - height, near, far);
};

export const perspectiveProjection = makeCameraFrustum;

const makeCameraState = (
  kind: CameraKind,
  spec: Readonly<{
    depthMode: DepthMode;
    position: Vec3;
    quaternion: Quat;
    near: number;
    far: number;
    projectionMatrix: Mat4;
  }>,
): CameraState => {
  const { worldMatrix, viewMatrix } = cameraPose(spec.position, spec.quaternion);
  return {
    kind,
    depthMode: spec.depthMode,
    position: spec.position,
    quaternion: spec.quaternion,
    worldMatrix,
    viewMatrix,
    projectionMatrix: spec.projectionMatrix,
    near: spec.near,
    far: spec.far,
  };
};

export const perspectiveCamera = (
  options: Readonly<{
    fovDegrees?: number;
    aspect?: number;
    near?: number;
    far?: number;
    zoom?: number;
    position?: Vec3;
    quaternion?: Quat;
    depthMode?: DepthMode;
  }> = {},
): CameraState => {
  const near = options.near ?? DEFAULT_NEAR;
  const far = options.far ?? DEFAULT_FAR;
  const depthMode = options.depthMode ?? "webgpu-zero-to-one";
  return makeCameraState("perspective", {
    depthMode,
    position: options.position ?? vec3(),
    quaternion: options.quaternion ?? quatIdentity(),
    near,
    far,
    projectionMatrix: perspectiveProjection({
      fovDegrees: options.fovDegrees ?? DEFAULT_FOV,
      aspect: options.aspect ?? ONE,
      near,
      far,
      zoom: options.zoom ?? ONE,
      depthMode,
    }),
  });
};

const orthoProjection = (
  bounds: Readonly<{
    left: number;
    right: number;
    top: number;
    bottom: number;
    near: number;
    far: number;
    zoom: number;
  }>,
  depthMode: DepthMode,
): Mat4 => {
  const dx = (bounds.right - bounds.left) / (TWO * bounds.zoom);
  const dy = (bounds.top - bounds.bottom) / (TWO * bounds.zoom);
  const cx = (bounds.right + bounds.left) * HALF;
  const cy = (bounds.top + bounds.bottom) * HALF;
  if (depthMode === "webgpu-zero-to-one") {
    return orthographicWebGpu(cx - dx, cx + dx, cy + dy, cy - dy, bounds.near, bounds.far);
  }
  return orthographicWebGl(cx - dx, cx + dx, cy + dy, cy - dy, bounds.near, bounds.far);
};

export const orthographicCamera = (
  options: Readonly<{
    left: number;
    right: number;
    top: number;
    bottom: number;
    near?: number;
    far?: number;
    zoom?: number;
    position?: Vec3;
    quaternion?: Quat;
    depthMode?: DepthMode;
  }>,
): CameraState => {
  const near = options.near ?? DEFAULT_NEAR;
  const far = options.far ?? DEFAULT_FAR;
  const depthMode = options.depthMode ?? "webgpu-zero-to-one";
  return makeCameraState("orthographic", {
    depthMode,
    position: options.position ?? vec3(),
    quaternion: options.quaternion ?? quatIdentity(),
    near,
    far,
    projectionMatrix: orthoProjection(
      {
        left: options.left,
        right: options.right,
        top: options.top,
        bottom: options.bottom,
        near,
        far,
        zoom: options.zoom ?? ONE,
      },
      depthMode,
    ),
  });
};

export const cameraLookAt = (
  camera: CameraState,
  target: Vec3,
  up: Vec3 = vec3(ZERO, ONE, ZERO),
): CameraState => {
  const rot = mat4LookAt(camera.position, target, up);
  const quaternion = quatFromRotationMatrix(rot);
  const trans = mat4Compose(camera.position, quatIdentity(), vec3(ONE, ONE, ONE));
  const worldMatrix = mat4Multiply(trans, rot);
  return { ...camera, quaternion, worldMatrix, viewMatrix: mat4Invert(worldMatrix) };
};

export const stereoEyeMatrices = (
  eyeSep = DEFAULT_EYE_SEP,
): Readonly<{ leftOffsetX: number; rightOffsetX: number }> => ({
  leftOffsetX: -eyeSep * HALF,
  rightOffsetX: eyeSep * HALF,
});
