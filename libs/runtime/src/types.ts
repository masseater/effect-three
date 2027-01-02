import type { vec3 } from "@effect-three/math/math";

export type Vec3 = ReturnType<typeof vec3>;

/** @hime5 effect-three.runtime.types.ray */
export interface RayDescriptor {
  readonly origin: Vec3;
  readonly direction: Vec3;
}

/** @hime5 effect-three.runtime.types.raycast-hit */
export interface RaycastHit {
  readonly distance: number;
  readonly point: Vec3;
  readonly normal: Vec3;
  readonly faceIndex: number;
  readonly instanceId: number;
}
