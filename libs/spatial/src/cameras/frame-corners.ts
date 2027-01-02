import {
  createQuat,
  mat4MakePerspective,
  vec3,
  vec3ApplyQuat,
  vec3Cross,
  vec3Distance,
  vec3Dot,
  vec3Normalize,
  vec3Sub,
} from "@effect-three/math/math";
import { NOTHING, RAD_TO_DEG, WHOLE } from "@effect-three/numbers";

import type { Vec3 } from "#/types.ts";

import type { MutablePerspectiveCamera } from "./mutable-perspective-camera.ts";

/** @hime5 effect-three.cameras.frame-corners.window */
export interface WindowCorners {
  readonly bottomLeft: Vec3;
  readonly bottomRight: Vec3;
  readonly topLeft: Vec3;
}

type WindowCamera = Readonly<
  Pick<
    MutablePerspectiveCamera,
    | "aspect"
    | "depthMode"
    | "far"
    | "near"
    | "position"
    | "projectionMatrix"
    | "projectionMatrixInverse"
    | "quaternion"
    | "reversedDepth"
  >
>;

/** @hime5 effect-three.cameras.frame-corners.window-axes */
interface WindowAxes {
  readonly right: Vec3;
  readonly up: Vec3;
  readonly out: Vec3;
}

const axesOf = ({ bottomLeft, bottomRight, topLeft }: WindowCorners): WindowAxes => {
  const right = vec3Normalize(vec3Sub(bottomRight, bottomLeft));
  const up = vec3Normalize(vec3Sub(topLeft, bottomLeft));
  return { right, up, out: vec3Normalize(vec3Cross(right, up)) };
};

const aimAlong = ({ out, up }: WindowAxes): ReturnType<typeof createQuat> => {
  const upright = createQuat().setFromUnitVectors(vec3(NOTHING, WHOLE, NOTHING), up);
  const front = vec3ApplyQuat(vec3(NOTHING, NOTHING, WHOLE), upright);
  return createQuat().setFromUnitVectors(front, out).multiply(upright);
};

const projectionThrough = (
  camera: WindowCamera,
  corners: WindowCorners,
  { out, right, up }: WindowAxes,
): ReturnType<typeof mat4MakePerspective> => {
  const { depthMode, far, near, position, reversedDepth } = camera;
  const fromEye = vec3Sub(corners.bottomLeft, position);
  const shrink = near / -vec3Dot(fromEye, out);
  return mat4MakePerspective({
    left: vec3Dot(right, fromEye) * shrink,
    right: vec3Dot(right, vec3Sub(corners.bottomRight, position)) * shrink,
    bottom: vec3Dot(up, fromEye) * shrink,
    top: vec3Dot(up, vec3Sub(corners.topLeft, position)) * shrink,
    near,
    far,
    depthMode: depthMode ?? "webgpu-zero-to-one",
    reversedDepth,
  });
};

export const frameCorners = <Camera extends WindowCamera>(
  camera: Camera,
  corners: WindowCorners,
): Camera => {
  const axes = axesOf(corners);
  camera.quaternion.copy(aimAlong(axes));
  camera.projectionMatrix.copy(projectionThrough(camera, corners, axes));
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  return camera;
};

export const framedFov = (
  { aspect, position }: Readonly<Pick<MutablePerspectiveCamera, "aspect" | "position">>,
  { bottomLeft, bottomRight, topLeft }: WindowCorners,
): number => {
  const reach = vec3Distance(bottomRight, bottomLeft) + vec3Distance(topLeft, bottomLeft);
  const angle = Math.atan(reach / vec3Distance(bottomLeft, position));
  return (RAD_TO_DEG / Math.min(WHOLE, aspect)) * angle;
};
