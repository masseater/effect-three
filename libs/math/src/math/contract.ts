/** @hime5 effect-three.types.euler-order */
export type EulerOrder = "XYZ" | "YXZ" | "ZXY" | "ZYX" | "YZX" | "XZY";

/** @hime5 effect-three.types.quat */
export interface Quat {
  readonly x: number;
  readonly y: number;
  readonly zz: number;
  readonly ww: number;
}

/** @hime5 effect-three.types.mat3 */
export type Mat3 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

/** @hime5 effect-three.types.mat4 */
export type Mat4 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

/** @hime5 effect-three.types.depth-mode */
export type DepthMode = "webgpu-zero-to-one" | "webgl-neg-one-to-one";
