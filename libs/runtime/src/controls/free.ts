import {
  eulerFromQuat,
  quatFromAxisAngle,
  quatFromEuler,
  quatMultiply,
  quatNormalize,
  vec3,
  vec3Add,
  vec3ApplyQuat,
  vec3Cross,
  vec3Length,
  vec3Normalize,
  vec3Scale,
} from "@effect-three/math/math";
import { MIDPOINT, NOTHING, STEP, WHOLE } from "@effect-three/numbers";
import { Number as EffNumber } from "effect";

import type { Vec3 } from "#/types.ts";

import type { Quat, TransformGizmoAxis, TransformGizmoMode } from "./contract.ts";

/** @hime5 effect-three.runtime.controls.free-pose */
export interface FreeControlsState {
  readonly position: Vec3;
  readonly quaternion: Quat;
  readonly yaw: number;
  readonly pitch: number;
}

/** @hime5 effect-three.runtime.controls.pitch-margin */
const PITCH_MARGIN_RAD = 0.0001;

/** @hime5 effect-three.runtime.controls.pitch-limit */
const MAX_PITCH_RAD = Math.PI * MIDPOINT - PITCH_MARGIN_RAD;

export const createFlyControls = (position: Vec3, quaternion: Quat): FreeControlsState => {
  const eul = eulerFromQuat(quaternion, "YXZ");
  return { position, quaternion: quatNormalize(quaternion), yaw: eul.y, pitch: eul.x };
};

export const updateFlyControls = (
  state: FreeControlsState,
  moveLocal: Vec3,
  rotDelta: Readonly<{ yaw: number; pitch: number; roll: number }>,
): FreeControlsState => {
  const deltaQ = quatFromEuler({
    x: rotDelta.pitch,
    y: rotDelta.yaw,
    zz: rotDelta.roll,
    order: "YXZ",
  });
  const nextQuat = quatNormalize(quatMultiply(state.quaternion, deltaQ));
  const eul = eulerFromQuat(nextQuat, "YXZ");
  return {
    position: vec3Add(state.position, vec3ApplyQuat(moveLocal, nextQuat)),
    quaternion: nextQuat,
    yaw: eul.y,
    pitch: eul.x,
  };
};

export const createFirstPersonControls = createFlyControls;

export const updateFirstPersonControls = (
  state: FreeControlsState,
  moveLocal: Vec3,
  lookDelta: Readonly<{ yaw: number; pitch: number }>,
): FreeControlsState => {
  const yaw = state.yaw + lookDelta.yaw;
  const pitch = EffNumber.clamp(state.pitch + lookDelta.pitch, {
    minimum: -MAX_PITCH_RAD,
    maximum: MAX_PITCH_RAD,
  });
  const nextQuat = quatFromEuler({ x: pitch, y: yaw, zz: 0, order: "YXZ" });
  return {
    position: vec3Add(state.position, vec3ApplyQuat(moveLocal, nextQuat)),
    quaternion: nextQuat,
    yaw,
    pitch,
  };
};

export const createPointerLockControls = createFlyControls;

export const rotatePointerLockEuler = (
  state: FreeControlsState,
  deltaYaw: number,
  deltaPitch: number,
): FreeControlsState =>
  updateFirstPersonControls(state, vec3(), { yaw: deltaYaw, pitch: deltaPitch });

export const movePointerLockForward = (
  state: FreeControlsState,
  distance: number,
): FreeControlsState => {
  const right = vec3ApplyQuat(vec3(WHOLE, NOTHING, NOTHING), state.quaternion);
  const forwardXz = vec3Normalize(vec3Cross(vec3(NOTHING, WHOLE, NOTHING), right));
  return { ...state, position: vec3Add(state.position, vec3Scale(forwardXz, distance)) };
};

export const movePointerLockRight = (
  state: FreeControlsState,
  distance: number,
): FreeControlsState => {
  const right = vec3ApplyQuat(vec3(WHOLE, NOTHING, NOTHING), state.quaternion);
  return { ...state, position: vec3Add(state.position, vec3Scale(right, distance)) };
};

/** @hime5 effect-three.runtime.controls.transform-state */
export interface TransformControlsState {
  readonly mode: TransformGizmoMode;
  readonly axis: TransformGizmoAxis;
  readonly position: Vec3;
  readonly quaternion: Quat;
  readonly scale: Vec3;
}

export const createTransformControls = (
  mode: TransformGizmoMode,
  axis: TransformGizmoAxis,
  pose: Readonly<{ position: Vec3; quaternion: Quat; scale: Vec3 }>,
): TransformControlsState => ({ mode, axis, ...pose });

const axisMask = (axis: TransformGizmoAxis): Vec3 => {
  if (axis === "x") {
    return vec3(WHOLE, NOTHING, NOTHING);
  }
  if (axis === "y") {
    return vec3(NOTHING, WHOLE, NOTHING);
  }
  if (axis === "zz") {
    return vec3(NOTHING, NOTHING, WHOLE);
  }
  return vec3(WHOLE, WHOLE, WHOLE);
};

export const applyTransformDrag = (
  state: TransformControlsState,
  delta: number,
): TransformControlsState => {
  const mask = axisMask(state.axis);
  if (state.mode === "translate") {
    return { ...state, position: vec3Add(state.position, vec3Scale(mask, delta)) };
  }
  if (state.mode === "rotate") {
    const rot = quatFromAxisAngle(vec3Normalize(mask), delta);
    return { ...state, quaternion: quatNormalize(quatMultiply(rot, state.quaternion)) };
  }
  const factor = Math.max(Number.EPSILON, STEP + delta);
  const scaleAxis = (value: number, maskVal: number): number => {
    if (maskVal > NOTHING) {
      return value * factor;
    }
    return value;
  };
  return {
    ...state,
    scale: vec3(
      scaleAxis(state.scale.x, mask.x),
      scaleAxis(state.scale.y, mask.y),
      scaleAxis(state.scale.zz, mask.zz),
    ),
  };
};

export const createDragControls = (anchor: Vec3): Readonly<{ anchor: Vec3; offset: Vec3 }> => ({
  anchor,
  offset: vec3(),
});

export const projectDragPlanePoint = (
  state: Readonly<{ anchor: Vec3; offset: Vec3 }>,
  hitPoint: Vec3,
): Readonly<{ anchor: Vec3; offset: Vec3 }> => ({
  anchor: state.anchor,
  offset: vec3(
    hitPoint.x - state.anchor.x,
    hitPoint.y - state.anchor.y,
    hitPoint.zz - state.anchor.zz,
  ),
});

export const createArcballControls = (quaternion: Quat): Readonly<{ quaternion: Quat }> => ({
  quaternion: quatNormalize(quaternion),
});

export const projectArcballVec3 = (ndcX: number, ndcY: number): Vec3 => {
  const distSq = ndcX * ndcX + ndcY * ndcY;
  if (distSq <= WHOLE) {
    return vec3Normalize(vec3(ndcX, ndcY, Math.sqrt(WHOLE - distSq)));
  }
  const inv = WHOLE / Math.max(Number.EPSILON, Math.sqrt(distSq));
  return vec3(ndcX * inv, ndcY * inv, NOTHING);
};

export const updateArcballControls = (
  state: Readonly<{ quaternion: Quat }>,
  fromNdc: Readonly<{ x: number; y: number }>,
  toNdc: Readonly<{ x: number; y: number }>,
): Readonly<{ quaternion: Quat }> => {
  const va = projectArcballVec3(fromNdc.x, fromNdc.y);
  const vb = projectArcballVec3(toNdc.x, toNdc.y);
  const axis = vec3(
    va.y * vb.zz - va.zz * vb.y,
    va.zz * vb.x - va.x * vb.zz,
    va.x * vb.y - va.y * vb.x,
  );
  const axisLen = vec3Length(axis);
  if (axisLen <= Number.EPSILON) {
    return state;
  }
  const dot = EffNumber.clamp(va.x * vb.x + va.y * vb.y + va.zz * vb.zz, {
    minimum: -WHOLE,
    maximum: 1,
  });
  const deltaQ = quatFromAxisAngle(vec3Scale(axis, WHOLE / axisLen), Math.acos(dot));
  return { quaternion: quatNormalize(quatMultiply(deltaQ, state.quaternion)) };
};
