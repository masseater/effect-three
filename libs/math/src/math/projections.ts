import { NEG_ONE, ONE, TWO, ZERO } from "@effect-three/core/numbers";

import type { DepthMode, Mat4, Vec3 } from "#/types.ts";

import { vec3, vec3Cross, vec3LengthSq, vec3Normalize } from "./vec3.ts";

/** @hime5 effect-three.math.projections.lookat-epsilon */
const LOOKAT_EPSILON = 1e-4;

/** @hime5 effect-three.math.projections.frustum-args */
type FrustumArgs = readonly [
  left: number,
  right: number,
  top: number,
  bottom: number,
  near: number,
  far: number,
];

/** @hime5 effect-three.math.projections.projection-options */
export interface ProjectionFrustumOptions {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly near: number;
  readonly far: number;
  readonly depthMode?: DepthMode;
  readonly reversedDepth?: boolean;
}

const perspectiveDepth = (
  near: number,
  far: number,
  options: Readonly<{ depthMode: DepthMode; reversedDepth: boolean }>,
): Readonly<{ depthC: number; depthD: number }> => {
  const span = far - near;
  if (options.reversedDepth) {
    return { depthC: near / span, depthD: (far * near) / span };
  }
  if (options.depthMode === "webgpu-zero-to-one") {
    return { depthC: -far / span, depthD: (-far * near) / span };
  }
  return { depthC: -(far + near) / span, depthD: -(TWO * far * near) / span };
};

const buildPerspective = (args: FrustumArgs, depthMode: DepthMode, reversedDepth = false): Mat4 => {
  const [left, right, top, bottom, near, far] = args;
  const xScale = (TWO * near) / (right - left);
  const yScale = (TWO * near) / (top - bottom);
  const xOffset = (right + left) / (right - left);
  const yOffset = (top + bottom) / (top - bottom);
  const { depthC, depthD } = perspectiveDepth(near, far, { depthMode, reversedDepth });
  return [
    xScale,
    ZERO,
    ZERO,
    ZERO,
    ZERO,
    yScale,
    ZERO,
    ZERO,
    xOffset,
    yOffset,
    depthC,
    NEG_ONE,
    ZERO,
    ZERO,
    depthD,
    ZERO,
  ];
};

const orthoDepth = (
  near: number,
  far: number,
  options: Readonly<{ depthMode: DepthMode; reversedDepth: boolean }>,
): Readonly<{ depthScale: number; depthShift: number }> => {
  const invP = ONE / (far - near);
  if (options.reversedDepth) {
    return { depthScale: invP, depthShift: far * invP };
  }
  if (options.depthMode === "webgpu-zero-to-one") {
    return { depthScale: -invP, depthShift: -near * invP };
  }
  return { depthScale: -TWO * invP, depthShift: -(far + near) * invP };
};

const buildOrtho = (args: FrustumArgs, depthMode: DepthMode, reversedDepth = false): Mat4 => {
  const [left, right, top, bottom, near, far] = args;
  const invW = ONE / (right - left);
  const invH = ONE / (top - bottom);
  const { depthScale, depthShift } = orthoDepth(near, far, { depthMode, reversedDepth });
  return [
    TWO * invW,
    ZERO,
    ZERO,
    ZERO,
    ZERO,
    TWO * invH,
    ZERO,
    ZERO,
    ZERO,
    ZERO,
    depthScale,
    ZERO,
    -(right + left) * invW,
    -(top + bottom) * invH,
    depthShift,
    ONE,
  ];
};

export const perspectiveWebGl = (...args: FrustumArgs): Mat4 =>
  buildPerspective(args, "webgl-neg-one-to-one");

export const perspectiveWebGpu = (...args: FrustumArgs): Mat4 =>
  buildPerspective(args, "webgpu-zero-to-one");

export const orthographicWebGl = (...args: FrustumArgs): Mat4 =>
  buildOrtho(args, "webgl-neg-one-to-one");

export const orthographicWebGpu = (...args: FrustumArgs): Mat4 =>
  buildOrtho(args, "webgpu-zero-to-one");

export const mat4MakePerspective = (options: ProjectionFrustumOptions): Mat4 =>
  buildPerspective(
    [options.left, options.right, options.top, options.bottom, options.near, options.far],
    options.depthMode ?? "webgl-neg-one-to-one",
    options.reversedDepth ?? false,
  );

export const mat4MakeOrthographic = (options: ProjectionFrustumOptions): Mat4 =>
  buildOrtho(
    [options.left, options.right, options.top, options.bottom, options.near, options.far],
    options.depthMode ?? "webgl-neg-one-to-one",
    options.reversedDepth ?? false,
  );

const fallbackLookAtAxes = (up: Vec3, zAxis: Vec3): Readonly<{ xAxis: Vec3; zAxis: Vec3 }> => {
  if (Math.abs(up.zz) === ONE) {
    const bumped = vec3Normalize(vec3(zAxis.x + LOOKAT_EPSILON, zAxis.y, zAxis.zz));
    return { xAxis: vec3Cross(up, bumped), zAxis: bumped };
  }
  const bumped = vec3Normalize(vec3(zAxis.x, zAxis.y, zAxis.zz + LOOKAT_EPSILON));
  return { xAxis: vec3Cross(up, bumped), zAxis: bumped };
};

const resolveLookAtAxes = (
  eye: Vec3,
  target: Vec3,
  up: Vec3,
): Readonly<{ xAxis: Vec3; yAxis: Vec3; zAxis: Vec3 }> => {
  const rawZ = vec3(eye.x - target.x, eye.y - target.y, eye.zz - target.zz);
  let zAxis = vec3(ZERO, ZERO, ONE);
  if (vec3LengthSq(rawZ) !== ZERO) {
    zAxis = vec3Normalize(rawZ);
  }
  let xAxis = vec3Cross(up, zAxis);
  if (vec3LengthSq(xAxis) === ZERO) {
    ({ zAxis, xAxis } = fallbackLookAtAxes(up, zAxis));
  }
  xAxis = vec3Normalize(xAxis);
  return { xAxis, yAxis: vec3Cross(zAxis, xAxis), zAxis };
};

export const mat4LookAt = (eye: Vec3, target: Vec3, up: Vec3): Mat4 => {
  const { xAxis, yAxis, zAxis } = resolveLookAtAxes(eye, target, up);
  return [
    xAxis.x,
    xAxis.y,
    xAxis.zz,
    ZERO,
    yAxis.x,
    yAxis.y,
    yAxis.zz,
    ZERO,
    zAxis.x,
    zAxis.y,
    zAxis.zz,
    ZERO,
    ZERO,
    ZERO,
    ZERO,
    ONE,
  ];
};
