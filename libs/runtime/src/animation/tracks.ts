import {
  sampleBezier,
  sampleCubic,
  sampleCubicSpline,
  sampleDiscrete,
  sampleLinear,
  sampleQuaternionCubicSpline,
  sampleQuaternionLinear,
} from "@effect-three/math/math";
import { NOTHING, NO_ITEMS, VEC3_SIZE, VEC4_SIZE } from "@effect-three/numbers";
import { Array as EffArray } from "effect";

import type { InterpolationMode, KeyframeTrackDescriptor, KeyframeTrackKind } from "./contract.ts";

/** @hime5 effect-three.runtime.animation.numeric-track-spec */
interface NumericTrackSpec {
  readonly values: readonly number[];
  readonly interpolation?: InterpolationMode;
  readonly inTangents?: readonly number[];
  readonly outTangents?: readonly number[];
}

export type TrackEndings = Pick<Parameters<typeof sampleCubic>[0], "endingStart" | "endingEnd">;

export const toSingles = (values: readonly number[]): readonly number[] =>
  EffArray.map((value: number) => Math.fround(value))(values);

const sizePerKey = (count: number, keys: number): number => {
  if (keys === NOTHING) {
    return NOTHING;
  }
  return count / keys;
};

const supportedInterpolation = (
  kind: KeyframeTrackKind,
  interpolation: InterpolationMode,
): InterpolationMode => {
  if (kind === "boolean" || kind === "string") {
    return "discrete";
  }
  if (kind === "quaternion" && interpolation === "smooth") {
    return "linear";
  }
  return interpolation;
};

export const keyframeTrack = (
  kind: Exclude<KeyframeTrackKind, "string">,
  name: string,
  spec: NumericTrackSpec & Readonly<{ times: readonly number[] }>,
): KeyframeTrackDescriptor => ({
  name,
  kind,
  times: toSingles(spec.times),
  values: toSingles(spec.values),
  stringValues: [],
  valueSize: sizePerKey(spec.values.length, spec.times.length),
  interpolation: supportedInterpolation(kind, spec.interpolation ?? "linear"),
  inTangents: toSingles(spec.inTangents ?? []),
  outTangents: toSingles(spec.outTangents ?? []),
});

export const numberKeyframeTrack = (
  name: string,
  times: readonly number[],
  spec: NumericTrackSpec,
): KeyframeTrackDescriptor => keyframeTrack("number", name, { ...spec, times });

export const vectorKeyframeTrack = (
  name: string,
  times: readonly number[],
  spec: NumericTrackSpec,
): KeyframeTrackDescriptor => keyframeTrack("vector", name, { ...spec, times });

export const quaternionKeyframeTrack = (
  name: string,
  times: readonly number[],
  spec: NumericTrackSpec,
): KeyframeTrackDescriptor => keyframeTrack("quaternion", name, { ...spec, times });

export const colorKeyframeTrack = (
  name: string,
  times: readonly number[],
  spec: NumericTrackSpec,
): KeyframeTrackDescriptor => keyframeTrack("color", name, { ...spec, times });

export const booleanKeyframeTrack = (
  name: string,
  times: readonly number[],
  values: readonly boolean[],
): KeyframeTrackDescriptor =>
  keyframeTrack("boolean", name, {
    times,
    values: EffArray.map(Number)(values),
  });

export const stringKeyframeTrack = (
  name: string,
  times: readonly number[],
  values: readonly string[],
): KeyframeTrackDescriptor => ({
  name,
  kind: "string",
  times: toSingles(times),
  values: [],
  stringValues: [...values],
  valueSize: sizePerKey(values.length, times.length),
  interpolation: "discrete",
  inTangents: [],
  outTangents: [],
});

export const hasTangents = (track: KeyframeTrackDescriptor): boolean =>
  track.inTangents.length > NO_ITEMS && track.outTangents.length > NO_ITEMS;

export const sampledSize = (track: KeyframeTrackDescriptor): number => {
  if (track.interpolation === "cubic-spline") {
    return track.valueSize / VEC3_SIZE;
  }
  return track.valueSize;
};

/** @hime5 effect-three.runtime.animation.sampled-track */
interface SampledTrack extends KeyframeTrackDescriptor {
  readonly stride: number;
}

const isTurn = (track: KeyframeTrackDescriptor): boolean =>
  track.kind === "quaternion" && sampledSize(track) >= VEC4_SIZE;

/** @hime5 effect-three.runtime.animation.samplers */
const SAMPLERS: Readonly<
  Record<
    Exclude<InterpolationMode, "smooth">,
    (track: SampledTrack, time: number) => readonly number[]
  >
> = {
  discrete: sampleDiscrete,
  linear: (track, time) => {
    if (isTurn(track)) {
      return sampleQuaternionLinear(track, time);
    }
    return sampleLinear(track, time);
  },
  bezier: (track, time) => {
    if (hasTangents(track)) {
      return sampleBezier(track, time);
    }
    return sampleLinear(track, time);
  },
  "cubic-spline": (track, time) => {
    if (isTurn(track)) {
      return sampleQuaternionCubicSpline(track, time);
    }
    return sampleCubicSpline(track, time);
  },
};

export const evaluateKeyframeTrackAt = (
  track: KeyframeTrackDescriptor,
  time: number,
  endings: TrackEndings = {},
): readonly number[] => {
  const source = { ...track, stride: track.valueSize };
  if (track.interpolation === "smooth") {
    return sampleCubic({ ...source, ...endings }, time);
  }
  return SAMPLERS[track.interpolation](source, time);
};

export const evaluateStringTrackAt = (
  track: KeyframeTrackDescriptor,
  time: number,
): readonly string[] =>
  sampleDiscrete({ times: track.times, values: track.stringValues, stride: track.valueSize }, time);
