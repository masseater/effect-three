import { FOUR, NEG_ONE, ONE, ZERO } from "@effect-three/core/numbers";
import { quatConjugate, quatMultiply, quatNormalize } from "@effect-three/math/math";
import { Array as EffArray, Option, Record as EffRecord, String as Str, pipe } from "effect";

import type { AnimationClipDescriptor, KeyframeTrackDescriptor } from "#/types.ts";

import {
  keepKeys,
  keyframeOrder,
  optimizeTrack,
  scaleTrack,
  shiftTrack,
  sortKeyframes,
  trimTrack,
  validateTrack,
} from "./track-edits.ts";
import { evaluateKeyframeTrackAt, numberKeyframeTrack, sampledSize, toSingles } from "./tracks.ts";

/** @hime5 effect-three.runtime.clips.frame-rate */
const FRAME_RATE = 30;

/** @hime5 effect-three.runtime.clips.numbered-name */
const NUMBERED_NAME = /^(?<name>[\w-]*?)(?<frame>\d+)$/u;

type ClipOptions = Readonly<Partial<Omit<AnimationClipDescriptor, "name" | "tracks">>>;

const longestTrack = (tracks: readonly KeyframeTrackDescriptor[]): number =>
  EffArray.reduce(tracks, ZERO, (longest, { times }) =>
    Math.max(longest, times[times.length - ONE] ?? ZERO),
  );

export const resetClipDuration = (clip: AnimationClipDescriptor): AnimationClipDescriptor => ({
  ...clip,
  duration: longestTrack(clip.tracks),
});

export const animationClip = (
  name: string,
  tracks: readonly KeyframeTrackDescriptor[],
  options: ClipOptions = {},
): AnimationClipDescriptor => {
  const clip: AnimationClipDescriptor = {
    name,
    duration: options.duration ?? NEG_ONE,
    tracks: [...tracks],
    blendMode: options.blendMode ?? "normal",
    uuid: options.uuid ?? "",
    userData: options.userData ?? {},
  };
  if (clip.duration < ZERO) {
    return resetClipDuration(clip);
  }
  return clip;
};

const mapTracks = (
  clip: AnimationClipDescriptor,
  edit: (track: KeyframeTrackDescriptor) => KeyframeTrackDescriptor,
): AnimationClipDescriptor => ({ ...clip, tracks: EffArray.map(edit)(clip.tracks) });

export const trimClip = (clip: AnimationClipDescriptor): AnimationClipDescriptor =>
  mapTracks(clip, (track) => trimTrack(track, ZERO, clip.duration));

export const optimizeClip = (clip: AnimationClipDescriptor): AnimationClipDescriptor =>
  mapTracks(clip, optimizeTrack);

export const validateClip = (clip: AnimationClipDescriptor): boolean =>
  pipe(clip.tracks, EffArray.every(validateTrack));

export const findClip = (
  clips: readonly AnimationClipDescriptor[],
  name: string,
): Option.Option<AnimationClipDescriptor> =>
  EffArray.findFirst(clips, (clip) => clip.name === name);

export const subclip = (
  clip: AnimationClipDescriptor,
  name: string,
  range: Readonly<{ startFrame: number; endFrame: number; fps?: number }>,
): AnimationClipDescriptor => {
  const fps = range.fps ?? FRAME_RATE;
  const kept = pipe(
    clip.tracks,
    EffArray.map((track) => {
      const keys = pipe(
        [...track.times.keys()],
        EffArray.filter((key) => {
          const frame = (track.times[key] ?? ZERO) * fps;
          return frame >= range.startFrame && frame < range.endFrame;
        }),
      );
      return keepKeys(track, keys);
    }),
    EffArray.filter(({ times }) => times.length > ZERO),
  );
  const earliest = EffArray.reduce(kept, Number.POSITIVE_INFINITY, (first, { times }) =>
    Math.min(first, times[ZERO] ?? first),
  );
  return resetClipDuration({
    ...clip,
    name,
    tracks: EffArray.map((track: KeyframeTrackDescriptor) => shiftTrack(track, -earliest))(kept),
  });
};

const readQuat = (values: readonly number[]): Parameters<typeof quatConjugate>[0] => {
  const [x = ZERO, y = ZERO, zz = ZERO, ww = ONE] = values;
  return { x, y, zz, ww };
};

const turnBack = (values: readonly number[], reference: readonly number[]): readonly number[] => {
  const undo = quatConjugate(quatNormalize(readQuat(reference)));
  return EffArray.flatMap((turn: readonly number[]) => {
    const { x, y, zz, ww } = quatMultiply(undo, readQuat(turn));
    return [x, y, zz, ww];
  })(EffArray.chunksOf(FOUR)(values));
};

const subtractReference = (
  track: KeyframeTrackDescriptor,
  reference: readonly number[],
): readonly number[] => {
  const channels = sampledSize(track);
  const skipped = (track.valueSize - channels) / (ONE + ONE);
  return EffArray.map((value: number, index) => {
    const channel = (index % track.valueSize) - skipped;
    if (channel < ZERO || channel >= channels) {
      return value;
    }
    return value - (reference[channel] ?? ZERO);
  })(track.values);
};

const makeTrackAdditive = (
  track: KeyframeTrackDescriptor,
  reference: readonly number[],
): KeyframeTrackDescriptor => {
  if (track.kind === "quaternion") {
    return { ...track, values: toSingles(turnBack(track.values, reference)) };
  }
  return { ...track, values: toSingles(subtractReference(track, reference)) };
};

const referenceValue = (track: KeyframeTrackDescriptor, time: number): readonly number[] => {
  const [first = ZERO] = track.times;
  if (time <= first) {
    return evaluateKeyframeTrackAt(track, Number.NEGATIVE_INFINITY);
  }
  return evaluateKeyframeTrackAt(track, time);
};

const canBeAdditive = ({ kind }: KeyframeTrackDescriptor): boolean =>
  kind !== "boolean" && kind !== "string";

export const makeClipAdditive = (
  clip: AnimationClipDescriptor,
  options: Readonly<{
    referenceFrame?: number;
    referenceClip?: AnimationClipDescriptor;
    fps?: number;
  }> = {},
): AnimationClipDescriptor => {
  let fps = options.fps ?? FRAME_RATE;
  if (fps <= ZERO) {
    fps = FRAME_RATE;
  }
  const time = (options.referenceFrame ?? ZERO) / fps;
  const references = pipe((options.referenceClip ?? clip).tracks, EffArray.filter(canBeAdditive));
  return {
    ...mapTracks(clip, (track) =>
      EffArray.findFirst(
        references,
        ({ name, kind }) => name === track.name && kind === track.kind,
      ).pipe(
        Option.map((reference) => makeTrackAdditive(track, referenceValue(reference, time))),
        Option.getOrElse(() => track),
      ),
    ),
    blendMode: "additive",
  };
};

const morphTrack = (
  names: readonly string[],
  index: number,
  noLoop: boolean,
): KeyframeTrackDescriptor => {
  const count = names.length;
  const stamps = [(index + count - ONE) % count, index, (index + ONE) % count];
  const order = keyframeOrder(stamps);
  const times = sortKeyframes(stamps, ONE, order);
  const values = sortKeyframes([ZERO, ONE, ZERO], ONE, order);
  const path = `.morphTargetInfluences[${names[index] ?? ""}]`;
  if (noLoop || times[ZERO] !== ZERO) {
    return numberKeyframeTrack(path, times, { values });
  }
  return numberKeyframeTrack(path, [...times, count], {
    values: [...values, values[ZERO] ?? ZERO],
  });
};

export const clipFromMorphSequence = (
  name: string,
  morphTargetNames: readonly string[],
  options: Readonly<{ fps: number; noLoop?: boolean }>,
): AnimationClipDescriptor =>
  animationClip(
    name,
    EffArray.map((_target: string, index) =>
      scaleTrack(morphTrack(morphTargetNames, index, options.noLoop ?? false), ONE / options.fps),
    )(morphTargetNames),
  );

const sequenceName = (morphTargetName: string): Option.Option<string> =>
  Str.match(NUMBERED_NAME)(morphTargetName).pipe(
    Option.flatMap(({ groups }) => Option.fromUndefinedOr(groups)),
    Option.flatMap(({ name }) => Option.fromUndefinedOr(name)),
  );

export const clipsFromMorphSequences = (
  morphTargetNames: readonly string[],
  options: Readonly<{ fps: number; noLoop?: boolean }>,
): readonly AnimationClipDescriptor[] => {
  const numbered = pipe(
    morphTargetNames,
    EffArray.filter((name) => Option.isSome(sequenceName(name))),
  );
  const groups = EffArray.groupBy(numbered, (name) =>
    Option.getOrElse(sequenceName(name), () => ""),
  );
  return EffArray.map(([name, names]: readonly [string, readonly string[]]) =>
    clipFromMorphSequence(name, names, options),
  )(EffRecord.toEntries(groups));
};

export const evaluateClipAt = (
  clip: AnimationClipDescriptor,
  time: number,
): Readonly<Record<string, readonly number[]>> =>
  pipe(
    clip.tracks,
    EffArray.filter(({ kind }) => kind !== "string"),
    EffArray.map((track) => [track.name, evaluateKeyframeTrackAt(track, time)] as const),
    EffRecord.fromEntries,
  );
