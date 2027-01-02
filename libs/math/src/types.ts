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
