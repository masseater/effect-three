import type { createEventDispatcher } from "@effect-three/spatial/events";
import type { Option } from "effect";

import type { AnimationBlendMode, AnimationClipDescriptor, AnimationLoopMode } from "./contract.ts";

/** @hime5 effect-three.runtime.action.settings */
export interface ActionSettings {
  readonly blendMode: AnimationBlendMode;
  readonly loopMode: AnimationLoopMode;
  readonly repetitions: number;
  readonly time: number;
  readonly timeScale: number;
  readonly weight: number;
  readonly paused: boolean;
  readonly enabled: boolean;
  readonly clampWhenFinished: boolean;
  readonly zeroSlopeAtStart: boolean;
  readonly zeroSlopeAtEnd: boolean;
}

/** @hime5 effect-three.runtime.action.handle */
export interface AnimationAction {
  readonly settings: ActionSettings;
  readonly configure: (settings: Readonly<Partial<ActionSettings>>) => AnimationAction;
  readonly play: () => AnimationAction;
  readonly stop: () => AnimationAction;
  readonly reset: () => AnimationAction;
  readonly isRunning: () => boolean;
  readonly isScheduled: () => boolean;
  readonly startAt: (time: number) => AnimationAction;
  readonly setLoop: (mode: AnimationLoopMode, repetitions: number) => AnimationAction;
  readonly setEffectiveWeight: (weight: number) => AnimationAction;
  readonly getEffectiveWeight: () => number;
  readonly setEffectiveTimeScale: (timeScale: number) => AnimationAction;
  readonly getEffectiveTimeScale: () => number;
  readonly fadeIn: (duration: number) => AnimationAction;
  readonly fadeOut: (duration: number) => AnimationAction;
  readonly crossFadeFrom: (
    fadeOutAction: AnimationAction,
    duration: number,
    warp?: boolean,
  ) => AnimationAction;
  readonly crossFadeTo: (
    fadeInAction: AnimationAction,
    duration: number,
    warp?: boolean,
  ) => AnimationAction;
  readonly stopFading: () => AnimationAction;
  readonly setDuration: (duration: number) => AnimationAction;
  readonly syncWith: (action: AnimationAction) => AnimationAction;
  readonly halt: (duration: number) => AnimationAction;
  readonly warp: (start: number, end: number, duration: number) => AnimationAction;
  readonly warpAndRestore: (start: number, end: number, duration: number) => AnimationAction;
  readonly stopWarping: () => AnimationAction;
  readonly getClip: () => AnimationClipDescriptor;
  readonly getRoot: () => object;
}

/** @hime5 effect-three.runtime.action.event */
export type AnimationMixerEvent =
  | Readonly<{ type: "loop"; action: AnimationAction; loopDelta: number }>
  | Readonly<{ type: "finished"; action: AnimationAction; direction: number }>;

/** @hime5 effect-three.runtime.action.usage */
export interface PoolUsage {
  readonly total: number;
  readonly inUse: number;
}

/** @hime5 effect-three.runtime.action-types.mixer-controls */
export interface MixerControls {
  readonly time: number;
  readonly timeScale: number;
  readonly stats: Readonly<{
    actions: PoolUsage;
    bindings: PoolUsage;
    controlInterpolants: PoolUsage;
  }>;
  readonly setTimeScale: (timeScale: number) => AnimationMixer;
  readonly getRoot: () => object;
  readonly clipAction: (
    clip: AnimationClipDescriptor,
    options?: Readonly<{ root?: object; blendMode?: AnimationBlendMode }>,
  ) => AnimationAction;
  readonly existingAction: (
    clip: AnimationClipDescriptor,
    root?: object,
  ) => Option.Option<AnimationAction>;
  readonly stopAllAction: () => AnimationMixer;
  readonly update: (deltaTime: number) => AnimationMixer;
  readonly setTime: (time: number) => AnimationMixer;
  readonly uncacheClip: (clip: AnimationClipDescriptor) => void;
  readonly uncacheRoot: (root: object) => void;
  readonly uncacheAction: (clip: AnimationClipDescriptor, root?: object) => void;
}

export interface AnimationMixer
  extends
    MixerControls,
    Omit<
      ReturnType<typeof createEventDispatcher<AnimationMixerEvent, MixerControls>>,
      "dispatchEvent"
    > {}
