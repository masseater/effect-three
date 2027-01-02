import { vec3Sub } from "@effect-three/math/math";
import { Array as EffArray, Option } from "effect";

import type { KeyframeTrackDescriptor } from "#/animation/contract.ts";
import { quaternionKeyframeTrack, vectorKeyframeTrack } from "#/animation/tracks.ts";
import type { Vec3 } from "#/types.ts";

import type { Bone } from "./ik-chain.ts";

/** @hime5 effect-three.runtime.animation.limbs.stance */
export interface Stance {
  readonly position: Vec3;
  readonly turn: readonly number[];
}

/** @hime5 effect-three.runtime.animation.limbs.followed-bone */
export interface Followed {
  readonly bone: Bone;
  readonly isHip: boolean;
}

export const stanceOf = ({ bone }: Followed): Stance => ({
  position: bone.position.toImmutable(),
  turn: bone.quaternion.toArray(),
});

export const tracksOf = (
  { bone, isHip }: Followed,
  stances: readonly Stance[],
  {
    times,
    isFirstPositionOrigin,
  }: { readonly times: readonly number[]; readonly isFirstPositionOrigin: boolean },
): readonly KeyframeTrackDescriptor[] => {
  const path = `.bones[${bone.name}]`;
  const turns = quaternionKeyframeTrack(`${path}.quaternion`, times, {
    values: EffArray.flatMap(({ turn }: Stance) => turn)(stances),
  });
  const origin = EffArray.head(stances).pipe(Option.filter(() => isFirstPositionOrigin));
  const placeOf = ({ position }: Stance): readonly number[] => {
    const { x, y, zz } = Option.match(origin, {
      onNone: () => position,
      onSome: (first) => vec3Sub(position, first.position),
    });
    return [x, y, zz];
  };
  if (!isHip) {
    return [turns];
  }
  const places = vectorKeyframeTrack(`${path}.position`, times, {
    values: EffArray.flatMap(placeOf)(stances),
  });
  return [places, turns];
};
