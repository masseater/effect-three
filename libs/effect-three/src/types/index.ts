import type { Option } from "effect";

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

/** @hime5 effect-three.types.numeric-typed-array */
export type NumericTypedArray =
  | Float32Array
  | Float64Array
  | Uint16Array
  | Uint32Array
  | Int16Array
  | Int32Array
  | Uint8Array
  | Int8Array;

/** @hime5 effect-three.types.axis-key */
export type AxisKey = "x" | "y" | "zz";

/** @hime5 effect-three.types.buffer-usage */
export type BufferUsage = "static-draw" | "dynamic-draw" | "stream-draw";

/** @hime5 effect-three.types.buffer-attribute */
export interface BufferAttribute {
  readonly array: NumericTypedArray;
  readonly itemSize: number;
  readonly normalized: boolean;
  readonly count: number;
  readonly usage: BufferUsage;
}

/** @hime5 effect-three.types.geometry-group */
export interface GeometryGroup {
  readonly start: number;
  readonly count: number;
  readonly materialIndex: number;
}

/** @hime5 effect-three.types.buffer-geometry */
export interface BufferGeometry {
  readonly attributes: Readonly<Record<string, BufferAttribute>>;
  readonly index: Option.Option<BufferAttribute>;
  readonly groups: readonly GeometryGroup[];
  readonly boundingBox: Option.Option<Box3>;
  readonly boundingSphere: Option.Option<Sphere>;
}
