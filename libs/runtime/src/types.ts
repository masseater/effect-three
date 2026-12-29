import type {
  box3Empty,
  mat4Identity,
  plane,
  quatIdentity,
  sphere,
  vec3,
} from "@effect-three/math/math";
import type { boxGeometry } from "@effect-three/spatial/geometry";

export type Vec3 = ReturnType<typeof vec3>;
export type Quat = ReturnType<typeof quatIdentity>;
export type Mat4 = ReturnType<typeof mat4Identity>;
export type Box3 = ReturnType<typeof box3Empty>;
export type Sphere = ReturnType<typeof sphere>;
export type Plane = ReturnType<typeof plane>;
export type BufferGeometry = ReturnType<typeof boxGeometry>;

/** @hime5 effect-three.runtime.types.interpolation-mode */
export type InterpolationMode = "discrete" | "linear" | "cubic-spline";

/** @hime5 effect-three.runtime.types.track-kind */
export type KeyframeTrackKind = "number" | "vector" | "quaternion" | "color" | "boolean" | "string";

/** @hime5 effect-three.runtime.types.keyframe-track */
export interface KeyframeTrackDescriptor {
  readonly name: string;
  readonly kind: KeyframeTrackKind;
  readonly times: readonly number[];
  readonly values: readonly number[];
  readonly stringValues: readonly string[];
  readonly valueSize: number;
  readonly interpolation: InterpolationMode;
}

/** @hime5 effect-three.runtime.types.animation-clip */
export interface AnimationClipDescriptor {
  readonly name: string;
  readonly duration: number;
  readonly tracks: readonly KeyframeTrackDescriptor[];
}

/** @hime5 effect-three.runtime.types.loop-mode */
export type AnimationLoopMode = "once" | "repeat" | "pingpong";

/** @hime5 effect-three.runtime.types.blend-mode */
export type AnimationBlendMode = "normal" | "additive";

/** @hime5 effect-three.runtime.types.animation-action */
export interface AnimationActionState {
  readonly id: string;
  readonly clip: AnimationClipDescriptor;
  readonly time: number;
  readonly rawPhase: number;
  readonly loopCount: number;
  readonly timeScale: number;
  readonly weight: number;
  readonly loopMode: AnimationLoopMode;
  readonly repetitions: number;
  readonly clampWhenFinished: boolean;
  readonly blendMode: AnimationBlendMode;
  readonly enabled: boolean;
  readonly paused: boolean;
  readonly finished: boolean;
}

/** @hime5 effect-three.runtime.types.animation-mixer */
export interface AnimationMixerState {
  readonly time: number;
  readonly timeScale: number;
  readonly actions: readonly AnimationActionState[];
}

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

/** @hime5 effect-three.runtime.types.distance-model */
export type AudioDistanceModel = "linear" | "inverse" | "exponential";

/** @hime5 effect-three.runtime.types.gizmo-mode */
export type TransformGizmoMode = "translate" | "rotate" | "scale";

/** @hime5 effect-three.runtime.types.gizmo-axis */
export type TransformGizmoAxis = "x" | "y" | "zz" | "xyz";
