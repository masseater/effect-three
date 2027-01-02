import type { createColor, vec3 } from "@effect-three/math/math";
import { LAST_OFFSET, MIDPOINT, NOTHING, TWICE, WHOLE } from "@effect-three/numbers";
import { Array as EffArray } from "effect";

import { animationClip } from "#/animation/clips.ts";
import type { AnimationClipDescriptor } from "#/animation/contract.ts";
import {
  booleanKeyframeTrack,
  colorKeyframeTrack,
  numberKeyframeTrack,
  vectorKeyframeTrack,
} from "#/animation/tracks.ts";

type Spread = ReturnType<typeof vec3>;

type Tint = ReturnType<ReturnType<typeof createColor>["toImmutable"]>;

/** @hime5 effect-three.runtime.animation.ready-clips.axis */
type TurnAxis = "x" | "y" | "z";

/** @hime5 effect-three.runtime.animation.ready-clips.rates */
const RATE = { keysPerSecond: 10, fullTurn: 360 } as const;

const keyTimes = (duration: number): readonly number[] =>
  EffArray.makeBy(Math.ceil(duration * RATE.keysPerSecond), (key) => key / RATE.keysPerSecond);

const oneTrack = (
  duration: number,
  track: AnimationClipDescriptor["tracks"][number],
): AnimationClipDescriptor => animationClip("", [track], { duration });

export const rotationClip = (period: number, axis: TurnAxis = "x"): AnimationClipDescriptor =>
  oneTrack(
    period,
    numberKeyframeTrack(`.rotation[${axis}]`, [NOTHING, period], {
      values: [NOTHING, RATE.fullTurn],
    }),
  );

export const scaleAxisClip = (period: number, axis: TurnAxis = "x"): AnimationClipDescriptor =>
  oneTrack(
    period,
    numberKeyframeTrack(`.scale[${axis}]`, [NOTHING, period], { values: [NOTHING, WHOLE] }),
  );

export const shakeClip = (
  duration: number,
  { x, y, zz }: Spread,
  random: () => number,
): AnimationClipDescriptor => {
  const times = keyTimes(duration);
  const jolt = (reach: number): number => (random() * TWICE - WHOLE) * reach;
  const values = EffArray.flatMap(() => EffArray.map(jolt)([x, y, zz]))(times);
  return oneTrack(duration, vectorKeyframeTrack(".position", times, { values }));
};

export const pulsationClip = (
  duration: number,
  pulseScale: number,
  random: () => number,
): AnimationClipDescriptor => {
  const times = keyTimes(duration);
  const values = EffArray.flatMap(() => {
    const size = random() * pulseScale;
    return [size, size, size];
  })(times);
  return oneTrack(duration, vectorKeyframeTrack(".scale", times, { values }));
};

export const visibilityClip = (duration: number): AnimationClipDescriptor =>
  oneTrack(
    duration,
    booleanKeyframeTrack(".visible", [NOTHING, duration * MIDPOINT, duration], [true, false, true]),
  );

export const materialColorClip = (
  duration: number,
  colors: readonly Tint[],
): AnimationClipDescriptor => {
  const gap = duration / Math.max(colors.length - LAST_OFFSET, WHOLE);
  const times = EffArray.map((_tint: Tint, key: number) => key * gap)(colors);
  const values = EffArray.flatMap(({ blue, green, red }: Tint) => [red, green, blue])(colors);
  return oneTrack(duration, colorKeyframeTrack(".material.color", times, { values }));
};
