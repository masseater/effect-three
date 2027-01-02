import {
  mat4Compose,
  mat4Invert,
  mat4LookAt,
  mat4MakeOrthographic,
  mat4MakePerspective,
  mat4Multiply,
  quatFromRotationMatrix,
  quatIdentity,
  vec3,
} from "@effect-three/math/math";
import {
  DEG_TO_RAD,
  MIDPOINT,
  NOTHING,
  TWICE,
  WHOLE,
  X_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Predicate } from "effect";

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

/** @hime5 effect-three.cameras.view-offset */
export interface CameraViewOffset {
  readonly fullWidth: number;
  readonly fullHeight: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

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

/** @hime5 effect-three.cameras.frustum-rect */
interface FrustumRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

const applyPerspectiveViewOffset = (
  rect: FrustumRect,
  viewOffset?: CameraViewOffset,
): FrustumRect => {
  if (Predicate.isUndefined(viewOffset)) {
    return rect;
  }
  const { fullWidth, fullHeight } = viewOffset;
  return {
    left: rect.left + (viewOffset.x * rect.width) / fullWidth,
    top: rect.top - (viewOffset.y * rect.height) / fullHeight,
    width: (rect.width * viewOffset.width) / fullWidth,
    height: (rect.height * viewOffset.height) / fullHeight,
  };
};

const cameraPose = (
  position: Vec3,
  quaternion: Quat,
): Readonly<{ worldMatrix: Mat4; viewMatrix: Mat4 }> => {
  const worldMatrix = mat4Compose(position, quaternion, vec3(WHOLE, WHOLE, WHOLE));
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
    reversedDepth?: boolean;
    viewOffset?: CameraViewOffset;
    filmSkew?: number;
  }>,
): Mat4 => {
  const near = options.near ?? DEFAULT_NEAR;
  const far = options.far ?? DEFAULT_FAR;
  const top =
    (near * Math.tan(DEG_TO_RAD * MIDPOINT * (options.fovDegrees ?? DEFAULT_FOV))) /
    (options.zoom ?? WHOLE);
  const height = TWICE * top;
  const width = (options.aspect ?? WHOLE) * height;
  const rect = applyPerspectiveViewOffset(
    { left: -MIDPOINT * width, top, width, height },
    options.viewOffset,
  );
  const left = rect.left + near * (options.filmSkew ?? NOTHING);
  return mat4MakePerspective({
    left,
    right: left + rect.width,
    top: rect.top,
    bottom: rect.top - rect.height,
    near,
    far,
    depthMode: options.depthMode ?? "webgpu-zero-to-one",
    reversedDepth: options.reversedDepth ?? false,
  });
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

const computePerspectiveMat = (
  options: Readonly<{
    fovDegrees: number;
    aspect: number;
    near: number;
    far: number;
    zoom: number;
    depthMode: DepthMode;
    reversedDepth: boolean;
  }>,
  viewOffset?: CameraViewOffset,
): Mat4 => {
  if (Predicate.isNotUndefined(viewOffset)) {
    return perspectiveProjection({ ...options, viewOffset });
  }
  return perspectiveProjection(options);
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
    reversedDepth?: boolean;
    viewOffset?: CameraViewOffset;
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
    projectionMatrix: computePerspectiveMat(
      {
        fovDegrees: options.fovDegrees ?? DEFAULT_FOV,
        aspect: options.aspect ?? WHOLE,
        near,
        far,
        zoom: options.zoom ?? WHOLE,
        depthMode,
        reversedDepth: options.reversedDepth ?? false,
      },
      options.viewOffset,
    ),
  });
};

/** @hime5 effect-three.cameras.ortho-edges */
type OrthoEdges = readonly [number, number, number, number];

const applyOrthoViewOffset = (
  base: OrthoEdges,
  span: Readonly<{ spanW: number; spanH: number; zoom: number }>,
  viewOffset?: CameraViewOffset,
): OrthoEdges => {
  if (Predicate.isUndefined(viewOffset)) {
    return base;
  }
  const scaleW = span.spanW / viewOffset.fullWidth / span.zoom;
  const scaleH = span.spanH / viewOffset.fullHeight / span.zoom;
  const minX = base[X_OFFSET] + scaleW * viewOffset.x;
  const maxY = base[Z_OFFSET] - scaleH * viewOffset.y;
  return [minX, minX + scaleW * viewOffset.width, maxY, maxY - scaleH * viewOffset.height];
};

export const orthoProjection = (
  bounds: Readonly<{
    left: number;
    right: number;
    top: number;
    bottom: number;
    near: number;
    far: number;
    zoom: number;
    reversedDepth?: boolean;
    viewOffset?: CameraViewOffset;
  }>,
  depthMode: DepthMode,
): Mat4 => {
  const spanW = bounds.right - bounds.left;
  const spanH = bounds.top - bounds.bottom;
  const dx = spanW / (TWICE * bounds.zoom);
  const dy = spanH / (TWICE * bounds.zoom);
  const cx = (bounds.right + bounds.left) * MIDPOINT;
  const cy = (bounds.top + bounds.bottom) * MIDPOINT;
  const [minX, maxX, maxY, minY] = applyOrthoViewOffset(
    [cx - dx, cx + dx, cy + dy, cy - dy],
    { spanW, spanH, zoom: bounds.zoom },
    bounds.viewOffset,
  );
  return mat4MakeOrthographic({
    left: minX,
    right: maxX,
    top: maxY,
    bottom: minY,
    near: bounds.near,
    far: bounds.far,
    depthMode: depthMode ?? "webgpu-zero-to-one",
    reversedDepth: bounds.reversedDepth ?? false,
  });
};

const computeOrthoMat = (
  bounds: Readonly<{
    left: number;
    right: number;
    top: number;
    bottom: number;
    near: number;
    far: number;
    zoom: number;
    reversedDepth: boolean;
  }>,
  depthMode: DepthMode,
  viewOffset?: CameraViewOffset,
): Mat4 => {
  if (Predicate.isNotUndefined(viewOffset)) {
    return orthoProjection({ ...bounds, viewOffset }, depthMode);
  }
  return orthoProjection(bounds, depthMode);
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
    reversedDepth?: boolean;
    viewOffset?: CameraViewOffset;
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
    projectionMatrix: computeOrthoMat(
      {
        left: options.left,
        right: options.right,
        top: options.top,
        bottom: options.bottom,
        near,
        far,
        zoom: options.zoom ?? WHOLE,
        reversedDepth: options.reversedDepth ?? false,
      },
      depthMode,
      options.viewOffset,
    ),
  });
};

export const cameraLookAt = (
  camera: CameraState,
  target: Vec3,
  up: Vec3 = vec3(NOTHING, WHOLE, NOTHING),
): CameraState => {
  const rot = mat4LookAt(camera.position, target, up);
  const quaternion = quatFromRotationMatrix(rot);
  const trans = mat4Compose(camera.position, quatIdentity(), vec3(WHOLE, WHOLE, WHOLE));
  const worldMatrix = mat4Multiply(trans, rot);
  return { ...camera, quaternion, worldMatrix, viewMatrix: mat4Invert(worldMatrix) };
};

export const stereoEyeMatrices = (
  eyeSep = DEFAULT_EYE_SEP,
): Readonly<{ leftOffsetX: number; rightOffsetX: number }> => ({
  leftOffsetX: -eyeSep * MIDPOINT,
  rightOffsetX: eyeSep * MIDPOINT,
});
