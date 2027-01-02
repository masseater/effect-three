import type { createVec3 } from "@effect-three/math/math";
import type { createGroup } from "@effect-three/spatial/scene";
import type { Option } from "effect";

export type SpaceGroup = ReturnType<typeof createGroup>;

type Velocity = ReturnType<typeof createVec3>;

/** @hime5 effect-three.runtime.xr.vector */
type PoseVector = Readonly<Record<"x" | "y" | "z", number>>;

/** @hime5 effect-three.runtime.xr.pose */
export interface DevicePose {
  readonly transform: Readonly<{ matrix: Float32Array }>;
  readonly linearVelocity?: PoseVector | null | undefined;
  readonly angularVelocity?: PoseVector | null | undefined;
}

/** @hime5 effect-three.runtime.xr.joint-pose */
export interface JointPose extends Pick<DevicePose, "transform"> {
  readonly radius?: number | undefined;
}

/** @hime5 effect-three.runtime.xr.joint */
export interface HandJoint {
  readonly jointName: string;
}

/** @hime5 effect-three.runtime.xr.input-source */
export interface InputSource {
  readonly handedness?: string;
  readonly targetRaySpace: object;
  readonly gripSpace?: object | undefined;
  readonly hand?: Readonly<{ values: () => Iterable<HandJoint> }> | undefined;
}

/** @hime5 effect-three.runtime.xr.frame */
export interface DeviceFrame {
  readonly session: Readonly<{ visibilityState: string }>;
  readonly getPose: (space: object, reference: object) => DevicePose | null | undefined;
  readonly getJointPose: (joint: HandJoint, reference: object) => JointPose | null | undefined;
}

/** @hime5 effect-three.runtime.xr.tracked-space */
export interface TrackedSpace extends SpaceGroup {
  readonly hasLinearVelocity: boolean;
  readonly linearVelocity: Velocity;
  readonly hasAngularVelocity: boolean;
  readonly angularVelocity: Velocity;
}

/** @hime5 effect-three.runtime.xr.grip-space */
export interface GripSpace extends TrackedSpace {
  eventsEnabled: boolean;
}

/** @hime5 effect-three.runtime.xr.joint-space */
export interface JointSpace extends SpaceGroup {
  readonly jointRadius: Option.Option<number>;
}

/** @hime5 effect-three.runtime.xr.hand-space */
export interface HandSpace extends SpaceGroup {
  readonly joints: Readonly<Record<string, JointSpace>>;
  readonly inputState: Readonly<{ pinching: boolean }>;
}
