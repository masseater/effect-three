/** @hime5 effect-three.types.vec2 */
export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

/** @hime5 effect-three.types.vec3 */
export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly zz: number;
}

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

/** @hime5 effect-three.types.box3 */
export interface Box3 {
  readonly min: Vec3;
  readonly max: Vec3;
}

/** @hime5 effect-three.types.sphere */
export interface Sphere {
  readonly center: Vec3;
  readonly radius: number;
}

/** @hime5 effect-three.types.plane */
export interface Plane {
  readonly normal: Vec3;
  readonly constant: number;
}

/** @hime5 effect-three.types.frustum */
export type Frustum = readonly [Plane, Plane, Plane, Plane, Plane, Plane];
