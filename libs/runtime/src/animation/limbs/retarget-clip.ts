import { PAIR_SIZE, STEP } from "@effect-three/numbers";
import { Array as EffArray, Option } from "effect";

import { animationClip } from "#/animation/clips.ts";
import type { AnimationClipDescriptor } from "#/animation/contract.ts";

import type { Bone } from "./ik-chain.ts";
import { playOn } from "./playback.ts";
import { retargetPose } from "./retarget.ts";
import { boneNamed, DEFAULT_HIP, sourceNameOf } from "./rig.ts";
import type { RetargetOptions, Rig } from "./rig.ts";
import { scheduleOf } from "./schedule.ts";
import type { Pace, Schedule } from "./schedule.ts";
import { stanceOf, tracksOf } from "./stances.ts";
import type { Followed, Stance } from "./stances.ts";

/** @hime5 effect-three.runtime.animation.limbs.clip-options */
interface RetargetClipOptions extends RetargetOptions, Pace {
  readonly isFirstPositionOrigin?: boolean;
}

/** @hime5 effect-three.runtime.animation.limbs.end-margin */
const END_MARGIN = 1e-7;

const followedBones = (target: Rig, source: Rig, options: RetargetOptions): readonly Followed[] => {
  const { hip = DEFAULT_HIP } = options;
  const follow = (bone: Bone): Option.Option<Followed> => {
    const name = Option.getOrElse(sourceNameOf(bone, options), () => bone.name);
    return Option.as(boneNamed(source.bones, name), { bone, isHip: name === hip });
  };
  return EffArray.getSomes(EffArray.map(follow)(target.bones));
};

/** @hime5 effect-three.runtime.animation.limbs.take */
interface Take {
  readonly target: Rig;
  readonly source: Rig;
  readonly options: RetargetOptions;
}

const recordStances = (
  { options, source, target }: Take,
  followed: readonly Followed[],
  { clip, schedule }: { readonly clip: AnimationClipDescriptor; readonly schedule: Schedule },
): readonly (readonly Stance[])[] => {
  const playback = playOn(source, clip, schedule.start);
  const frames: (readonly Stance[])[] = [];
  for (let frame = 0; frame < schedule.frames; frame += STEP) {
    retargetPose(target, source, options);
    frames.push(EffArray.map(stanceOf)(followed));
    const isNearEnd = frame === schedule.frames - PAIR_SIZE;
    playback.advance(schedule.delta - Number(isNearEnd) * END_MARGIN);
  }
  playback.stop();
  return frames;
};

export const retargetClip = (
  rigs: Readonly<Pick<Take, "source" | "target">>,
  clip: AnimationClipDescriptor,
  options: RetargetClipOptions = {},
): AnimationClipDescriptor => {
  const { isFirstPositionOrigin = false } = options;
  const followed = followedBones(rigs.target, rigs.source, options);
  const schedule = scheduleOf(clip, options);
  const frames = recordStances({ ...rigs, options }, followed, { clip, schedule });
  const times = EffArray.map(
    (_stances: readonly Stance[], frame: number) => frame * schedule.delta,
  )(frames);
  const tracks = EffArray.flatMap((bone: Followed, order: number) =>
    tracksOf(
      bone,
      EffArray.getSomes(
        EffArray.map((frame: readonly Stance[]) => EffArray.get(frame, order))(frames),
      ),
      {
        isFirstPositionOrigin,
        times,
      },
    ),
  )(followed);
  return animationClip(clip.name, tracks);
};
