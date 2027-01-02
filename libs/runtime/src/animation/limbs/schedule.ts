import { LAST_OFFSET, NOTHING, NO_ITEMS } from "@effect-three/numbers";
import { Predicate } from "effect";

import type { AnimationClipDescriptor } from "#/animation/contract.ts";

/** @hime5 effect-three.runtime.animation.limbs.pace */
export interface Pace {
  readonly fps?: number;
  readonly trim?: { readonly start: number; readonly end: number };
}

/** @hime5 effect-three.runtime.animation.limbs.schedule */
export interface Schedule {
  readonly start: number;
  readonly frames: number;
  readonly delta: number;
}

const ownRate = ({ duration, tracks }: AnimationClipDescriptor): number => {
  let longest = NO_ITEMS;
  for (const { times } of tracks) {
    longest = Math.max(longest, times.length);
  }
  return longest / duration;
};

export const scheduleOf = (clip: AnimationClipDescriptor, { fps, trim }: Pace): Schedule => {
  const { duration } = clip;
  const rate = fps ?? ownRate(clip);
  const total = Math.round(duration * rate);
  const delta = duration / (total - LAST_OFFSET);
  if (Predicate.isUndefined(trim)) {
    return { delta, frames: total, start: NOTHING };
  }
  const skipped = Math.round(trim.start * rate);
  return {
    delta,
    frames: Math.min(Math.round(trim.end * rate), total) - skipped,
    start: trim.start,
  };
};
