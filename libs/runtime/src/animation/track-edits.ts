import {
  LAST_OFFSET,
  NOTHING,
  NO_ITEMS,
  PAIR_SIZE,
  STEP,
  WHOLE,
  X_OFFSET,
  Y_OFFSET,
} from "@effect-three/numbers";
import { Array as EffArray, Option, Order, pipe } from "effect";

import type { KeyframeTrackDescriptor } from "./contract.ts";
import { toSingles } from "./tracks.ts";

const mapTangentTimes = (
  tangents: readonly number[],
  move: (time: number) => number,
): readonly number[] =>
  EffArray.map((value: number, index) => {
    if (index % PAIR_SIZE === NOTHING) {
      return Math.fround(move(value));
    }
    return value;
  })(tangents);

const moveTimes = (
  track: KeyframeTrackDescriptor,
  move: (time: number) => number,
): KeyframeTrackDescriptor => ({
  ...track,
  times: toSingles(EffArray.map(move)(track.times)),
  inTangents: mapTangentTimes(track.inTangents, move),
  outTangents: mapTangentTimes(track.outTangents, move),
});

export const shiftTrack = (
  track: KeyframeTrackDescriptor,
  timeOffset: number,
): KeyframeTrackDescriptor => moveTimes(track, (time) => time + timeOffset);

export const scaleTrack = (
  track: KeyframeTrackDescriptor,
  timeScale: number,
): KeyframeTrackDescriptor => moveTimes(track, (time) => time * timeScale);

const keyValues = <TValue>(
  values: readonly TValue[],
  keys: readonly number[],
  size: number,
): readonly TValue[] =>
  EffArray.flatMap((key: number) => values.slice(key * size, (key + STEP) * size))(keys);

export const keepKeys = (
  track: KeyframeTrackDescriptor,
  keys: readonly number[],
): KeyframeTrackDescriptor => ({
  ...track,
  times: keyValues(track.times, keys, WHOLE),
  values: keyValues(track.values, keys, track.valueSize),
  stringValues: keyValues(track.stringValues, keys, track.valueSize),
});

const keyRange = (
  { times }: KeyframeTrackDescriptor,
  startTime: number,
  endTime: number,
): Readonly<{ from: number; until: number }> => {
  const from = EffArray.findFirstIndex(times, (time) => time >= startTime).pipe(
    Option.getOrElse(() => times.length),
  );
  const until = pipe(
    times,
    EffArray.findLastIndex((time) => time <= endTime),
    Option.match({ onNone: () => NOTHING, onSome: (last) => last + STEP }),
  );
  if (from >= until) {
    return { from: Math.max(until, WHOLE) - STEP, until: Math.max(until, WHOLE) };
  }
  return { from, until };
};

export const trimTrack = (
  track: KeyframeTrackDescriptor,
  startTime: number,
  endTime: number,
): KeyframeTrackDescriptor => {
  const { from, until } = keyRange(track, startTime, endTime);
  return keepKeys(
    track,
    EffArray.makeBy(until - from, (index) => from + index),
  );
};

export const validateTrack = (track: KeyframeTrackDescriptor): boolean =>
  track.times.length > NO_ITEMS &&
  Number.isInteger(track.valueSize) &&
  pipe(
    track.times,
    EffArray.every(
      (time, index) => !Number.isNaN(time) && (track.times[index - STEP] ?? time) <= time,
    ),
  ) &&
  pipe(
    track.values,
    EffArray.every((value) => !Number.isNaN(value)),
  );

const sameKeys = (
  values: readonly unknown[],
  size: number,
  [first, second]: readonly [number, number],
): boolean =>
  pipe(
    EffArray.makeBy(size, (index) => index),
    EffArray.every((index) => values[first * size + index] === values[second * size + index]),
  );

const isFlatAround = (track: KeyframeTrackDescriptor, key: number): boolean =>
  pipe(
    [key - STEP, key + STEP],
    EffArray.every(
      (near) =>
        sameKeys(track.values, track.valueSize, [key, near]) &&
        sameKeys(track.stringValues, track.valueSize, [key, near]),
    ),
  );

const isRedundantKey = (track: KeyframeTrackDescriptor, key: number): boolean => {
  const { times } = track;
  if (times[key] === times[key + Y_OFFSET] || (key === WHOLE && times[key] === times[X_OFFSET])) {
    return true;
  }
  return track.interpolation !== "smooth" && isFlatAround(track, key);
};

export const optimizeTrack = (track: KeyframeTrackDescriptor): KeyframeTrackDescriptor => {
  const last = track.times.length - LAST_OFFSET;
  const keys = EffArray.makeBy(track.times.length, (index) => index);
  return keepKeys(
    track,
    pipe(
      keys,
      EffArray.filter((key) => key === NOTHING || key === last || !isRedundantKey(track, key)),
    ),
  );
};

export const keyframeOrder = (times: readonly number[]): readonly number[] =>
  pipe(
    EffArray.makeBy(times.length, (index) => index),
    EffArray.sortBy<readonly number[]>(
      Order.mapInput(Order.Number, (index: number) => times[index] ?? NOTHING),
    ),
  );

export const sortKeyframes = <TValue>(
  values: readonly TValue[],
  size: number,
  order: readonly number[],
): readonly TValue[] => keyValues(values, order, size);
