/** @hime5 effect-three.runtime.types.interpolation-mode */
export type InterpolationMode = "discrete" | "linear" | "smooth" | "bezier" | "cubic-spline";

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
  readonly inTangents: readonly number[];
  readonly outTangents: readonly number[];
}

/** @hime5 effect-three.runtime.types.blend-mode */
export type AnimationBlendMode = "normal" | "additive";

/** @hime5 effect-three.runtime.types.animation-clip */
export interface AnimationClipDescriptor {
  readonly name: string;
  readonly duration: number;
  readonly tracks: readonly KeyframeTrackDescriptor[];
  readonly blendMode: AnimationBlendMode;
  readonly uuid: string;
  readonly userData: Readonly<Record<string, unknown>>;
}

/** @hime5 effect-three.runtime.types.loop-mode */
export type AnimationLoopMode = "once" | "repeat" | "pingpong";
