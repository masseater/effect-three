import type { vec3 } from "@effect-three/math/math";
import type { createBone } from "@effect-three/spatial/scene";

/** @hime5 effect-three.runtime.animation.limbs.link */
export interface IkLink {
  readonly index: number;
  readonly isEnabled?: boolean;
  readonly limitation?: ReturnType<typeof vec3>;
  readonly rotationMin?: ReturnType<typeof vec3>;
  readonly rotationMax?: ReturnType<typeof vec3>;
}

/** @hime5 effect-three.runtime.animation.limbs.chain */
export interface IkChain {
  readonly target: number;
  readonly effector: number;
  readonly links: readonly IkLink[];
  readonly iterations?: number;
  readonly minAngle?: number;
  readonly maxAngle?: number;
  readonly blend?: number;
}

export type Bone = ReturnType<typeof createBone>;
