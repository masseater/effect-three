import type {
  box3Empty,
  frustumFromProjection,
  mat3Identity,
  mat4Identity,
  quatIdentity,
  sphere,
  vec2,
  vec3,
} from "@effect-three/math/math";
import type { Option } from "effect";

export type Vec2 = ReturnType<typeof vec2>;
export type Vec3 = ReturnType<typeof vec3>;
export type Quat = ReturnType<typeof quatIdentity>;
export type Mat3 = ReturnType<typeof mat3Identity>;
export type Mat4 = ReturnType<typeof mat4Identity>;
export type Box3 = ReturnType<typeof box3Empty>;
export type Sphere = ReturnType<typeof sphere>;
export type Frustum = ReturnType<typeof frustumFromProjection>;
export type DepthMode = Parameters<typeof frustumFromProjection>[1];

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
