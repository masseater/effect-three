import type {
  box3Empty,
  createBox3,
  createEuler,
  createFrustum,
  createMat4,
  createQuat,
  createSphere,
  createVec3,
  frustumFromProjection,
  mat4Identity,
  quatIdentity,
  sphere,
  vec2,
  vec3,
} from "@effect-three/math/math";

export type Vec2 = ReturnType<typeof vec2>;

export type Vec3 = ReturnType<typeof vec3>;

export type Quat = ReturnType<typeof quatIdentity>;

export type Mat4 = ReturnType<typeof mat4Identity>;

export type Box3 = ReturnType<typeof box3Empty>;

export type Sphere = ReturnType<typeof sphere>;

export type DepthMode = Parameters<typeof frustumFromProjection>[1];

export type MutableVec3 = ReturnType<typeof createVec3>;

export type MutableQuat = ReturnType<typeof createQuat>;

export type MutableEuler = ReturnType<typeof createEuler>;

export type MutableMat4 = ReturnType<typeof createMat4>;

export type MutableBox3 = ReturnType<typeof createBox3>;

export type MutableSphere = ReturnType<typeof createSphere>;

export type MutableFrustum = ReturnType<typeof createFrustum>;

export type FrustumTest = Pick<MutableFrustum, "intersectsSphere">;

/** @hime5 effect-three.types.mat4-like */
export type Mat4Like = Mat4 | Readonly<{ elements: Float32Array }>;
