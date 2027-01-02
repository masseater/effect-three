import { Predicate } from "effect";

import type { AnimationClipDescriptor } from "#/animation/contract.ts";
import { createAnimationMixer } from "#/animation/mixer.ts";

import type { Rig } from "./rig.ts";

/** @hime5 effect-three.runtime.animation.limbs.playback */
interface Playback {
  readonly advance: (delta: number) => void;
  readonly stop: () => void;
}

export const playOn = (
  { bones, root }: Rig,
  clip: AnimationClipDescriptor,
  start: number,
): Playback => {
  const mixer = createAnimationMixer({ children: [...bones], name: "", skeleton: { bones } });
  const advance = (delta: number): void => {
    mixer.update(delta);
    if (Predicate.isNotUndefined(root)) {
      root.updateMatrixWorld();
    }
  };
  mixer.clipAction(clip).play();
  advance(start);
  const stop = (): void => {
    mixer.uncacheAction(clip);
  };
  return { advance, stop };
};
