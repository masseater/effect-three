import {
  mat4LookAt,
  quatFromAxisAngle,
  quatFromRotationMatrix,
  quatMultiply,
  quatNormalize,
  vec3,
  vec3Add,
  vec3ApplyQuat,
  vec3Length,
  vec3Normalize,
  vec3Scale,
  vec3Sub,
} from "@effect-three/math/math";
import { MIDPOINT, NOTHING, TWO_PI, VEC2_SIZE, WHOLE } from "@effect-three/numbers";
import { Number as EffNumber } from "effect";

import type { Vec3 } from "#/types.ts";

import type { Quat } from "./contract.ts";

/** @hime5 effect-three.runtime.controls.polar-eps */
const POLAR_EPS = 0.0001;

/** @hime5 effect-three.runtime.controls.default-damping */
const DEFAULT_DAMPING = 0.05;

/** @hime5 effect-three.runtime.controls.default-min-polar */
const DEFAULT_MIN_POLAR = POLAR_EPS;

/** @hime5 effect-three.runtime.controls.default-max-polar */
const DEFAULT_MAX_POLAR = Math.PI - POLAR_EPS;

/** @hime5 effect-three.runtime.controls.auto-rotate-div */
const DEFAULT_AUTO_ROTATE_DIV = 60;

/** @hime5 effect-three.runtime.controls.default-min-dist */
const DEFAULT_MIN_DIST = 0.01;

/** @hime5 effect-three.runtime.controls.default-max-dist */
const DEFAULT_MAX_DIST = 10_000;

/** @hime5 effect-three.runtime.controls.orbit-state */
export interface OrbitControlsState {
  readonly position: Vec3;
  readonly target: Vec3;
  readonly quaternion: Quat;
  readonly radius: number;
  readonly phi: number;
  readonly theta: number;
  readonly pendingDeltaTheta: number;
  readonly pendingDeltaPhi: number;
  readonly pendingPan: Vec3;
  readonly pendingScale: number;
  readonly minDistance: number;
  readonly maxDistance: number;
  readonly minPolarAngle: number;
  readonly maxPolarAngle: number;
  readonly minAzimuthAngle: number;
  readonly maxAzimuthAngle: number;
  readonly enableDamping: boolean;
  readonly dampingFactor: number;
  readonly screenSpacePanning: boolean;
  readonly autoRotate: boolean;
  readonly autoRotateSpeed: number;
}

const sphericalFromOffset = (
  offset: Vec3,
): Readonly<{ radius: number; phi: number; theta: number }> => {
  const radius = Math.max(Number.EPSILON, vec3Length(offset));
  const phi = Math.acos(EffNumber.clamp(offset.y / radius, { minimum: -WHOLE, maximum: 1 }));
  const theta = Math.atan2(offset.x, offset.zz);
  return { radius, phi, theta };
};

const offsetFromSpherical = (radius: number, phi: number, theta: number): Vec3 => {
  const sinPhi = Math.sin(phi);
  return vec3(
    radius * sinPhi * Math.sin(theta),
    radius * Math.cos(phi),
    radius * sinPhi * Math.cos(theta),
  );
};

const orientTowardTarget = (position: Vec3, target: Vec3): Quat => {
  const up = vec3(NOTHING, WHOLE, NOTHING);
  const lookMat = mat4LookAt(position, target, up);
  return quatNormalize(quatFromRotationMatrix(lookMat));
};

export const createOrbitControls = (
  position: Vec3,
  target: Vec3,
  options: Readonly<
    Partial<{
      minDistance: number;
      maxDistance: number;
      minPolarAngle: number;
      maxPolarAngle: number;
      minAzimuthAngle: number;
      maxAzimuthAngle: number;
      enableDamping: boolean;
      dampingFactor: number;
      screenSpacePanning: boolean;
      autoRotate: boolean;
      autoRotateSpeed: number;
    }>
  > = {},
): OrbitControlsState => {
  const sph = sphericalFromOffset(vec3Sub(position, target));
  return {
    position,
    target,
    quaternion: orientTowardTarget(position, target),
    radius: sph.radius,
    phi: sph.phi,
    theta: sph.theta,
    pendingDeltaTheta: 0,
    pendingDeltaPhi: 0,
    pendingPan: vec3(),
    pendingScale: 1,
    minDistance: options.minDistance ?? DEFAULT_MIN_DIST,
    maxDistance: options.maxDistance ?? DEFAULT_MAX_DIST,
    minPolarAngle: options.minPolarAngle ?? DEFAULT_MIN_POLAR,
    maxPolarAngle: options.maxPolarAngle ?? DEFAULT_MAX_POLAR,
    minAzimuthAngle: options.minAzimuthAngle ?? -Infinity,
    maxAzimuthAngle: options.maxAzimuthAngle ?? Infinity,
    enableDamping: options.enableDamping ?? false,
    dampingFactor: EffNumber.clamp(options.dampingFactor ?? DEFAULT_DAMPING, {
      minimum: 0,
      maximum: 1,
    }),
    screenSpacePanning: options.screenSpacePanning ?? true,
    autoRotate: options.autoRotate ?? false,
    autoRotateSpeed: options.autoRotateSpeed ?? VEC2_SIZE,
  };
};

export const createMapControls = (position: Vec3, target: Vec3): OrbitControlsState =>
  createOrbitControls(position, target, {
    screenSpacePanning: false,
    maxPolarAngle: Math.PI * MIDPOINT,
  });

export const rotateOrbitControls = (
  state: OrbitControlsState,
  deltaTheta: number,
  deltaPhi: number,
): OrbitControlsState => ({
  ...state,
  pendingDeltaTheta: state.pendingDeltaTheta + deltaTheta,
  pendingDeltaPhi: state.pendingDeltaPhi + deltaPhi,
});

export const zoomOrbitControls = (
  state: OrbitControlsState,
  scaleFactor: number,
): OrbitControlsState => ({
  ...state,
  pendingScale: state.pendingScale * Math.max(Number.EPSILON, scaleFactor),
});

export const panOrbitControls = (state: OrbitControlsState, offset: Vec3): OrbitControlsState => ({
  ...state,
  pendingPan: vec3Add(state.pendingPan, offset),
});

const stepFactor = (state: OrbitControlsState): number => {
  if (state.enableDamping) {
    return state.dampingFactor;
  }
  return WHOLE;
};

const remainingFactor = (state: OrbitControlsState): number => {
  if (state.enableDamping) {
    return WHOLE - state.dampingFactor;
  }
  return NOTHING;
};

const nextOrbitAngles = (
  state: OrbitControlsState,
  step: number,
  deltaSeconds: number,
): Readonly<{ theta: number; phi: number; radius: number }> => {
  let autoTheta = 0;
  if (state.autoRotate) {
    autoTheta =
      (TWO_PI / Math.max(WHOLE, DEFAULT_AUTO_ROTATE_DIV)) * state.autoRotateSpeed * deltaSeconds;
  }
  const theta = EffNumber.clamp(state.theta + state.pendingDeltaTheta * step - autoTheta, {
    minimum: state.minAzimuthAngle,
    maximum: state.maxAzimuthAngle,
  });
  const phi = EffNumber.clamp(state.phi + state.pendingDeltaPhi * step, {
    minimum: state.minPolarAngle,
    maximum: state.maxPolarAngle,
  });
  const radius = EffNumber.clamp(state.radius * state.pendingScale, {
    minimum: state.minDistance,
    maximum: state.maxDistance,
  });
  return { theta, phi, radius };
};

export const updateOrbitControls = (
  state: OrbitControlsState,
  deltaSeconds = NOTHING,
): OrbitControlsState => {
  const step = stepFactor(state);
  const keep = remainingFactor(state);
  const { theta, phi, radius } = nextOrbitAngles(state, step, deltaSeconds);
  const target = vec3Add(state.target, vec3Scale(state.pendingPan, step));
  const position = vec3Add(target, offsetFromSpherical(radius, phi, theta));
  return {
    ...state,
    position,
    target,
    quaternion: orientTowardTarget(position, target),
    radius,
    phi,
    theta,
    pendingDeltaTheta: state.pendingDeltaTheta * keep,
    pendingDeltaPhi: state.pendingDeltaPhi * keep,
    pendingPan: vec3Scale(state.pendingPan, keep),
    pendingScale: 1,
  };
};

export const updateMapControls = updateOrbitControls;

export const createTrackballControls = (
  position: Vec3,
  target: Vec3,
): Readonly<{ position: Vec3; target: Vec3; quaternion: Quat }> => ({
  position,
  target,
  quaternion: orientTowardTarget(position, target),
});

export const updateTrackballControls = (
  state: Readonly<{ position: Vec3; target: Vec3; quaternion: Quat }>,
  axis: Vec3,
  angleRad: number,
): Readonly<{ position: Vec3; target: Vec3; quaternion: Quat }> => {
  if (vec3Length(axis) <= Number.EPSILON) {
    return state;
  }
  const rot = quatFromAxisAngle(vec3Normalize(axis), angleRad);
  const rotatedOffset = vec3ApplyQuat(vec3Sub(state.position, state.target), rot);
  return {
    position: vec3Add(state.target, rotatedOffset),
    target: state.target,
    quaternion: quatNormalize(quatMultiply(rot, state.quaternion)),
  };
};
