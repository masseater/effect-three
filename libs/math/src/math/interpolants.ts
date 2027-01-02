import { FOUR, HALF, ONE, SIX, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { Array as EffArray, Number as EffNumber, Option } from "effect";

import type { Quat } from "#/types.ts";

import { quatNormalize, quatSlerp } from "./rotation.ts";

/** @hime5 effect-three.math.interpolants.newton */
const NEWTON = { rounds: 8, threshold: 1e-10 } as const;

/** @hime5 effect-three.math.interpolants.ending */
export type EndingMode = "zero-curvature" | "zero-slope" | "wrap-around";

export interface ValueTrack<TValue> {
  readonly times: readonly number[];
  readonly values: readonly TValue[];
  readonly stride: number;
}

interface SampleTrack extends ValueTrack<number> {}

/** @hime5 effect-three.math.interpolants.cubic-track */
interface CubicTrack extends SampleTrack {
  readonly endingStart?: EndingMode;
  readonly endingEnd?: EndingMode;
}

/** @hime5 effect-three.math.interpolants.bezier-track */
interface BezierTrack extends SampleTrack {
  readonly inTangents?: readonly number[];
  readonly outTangents?: readonly number[];
}

/** @hime5 effect-three.math.interpolants.interval */
export interface SampleInterval {
  readonly right: number;
  readonly start: number;
  readonly end: number;
  readonly weight: number;
}

const countStarted = (times: readonly number[], queryTime: number): number => {
  let low = ZERO;
  let high = times.length;
  while (low < high) {
    const mid = Math.floor((low + high) / TWO);
    if (queryTime < (times[mid] ?? ZERO)) {
      high = mid;
    } else {
      low = mid + ONE;
    }
  }
  return low;
};

const sliceAt = <TValue>(values: readonly TValue[], index: number, stride: number): TValue[] =>
  values.slice(index * stride, (index + ONE) * stride);

export const sampleInterpolated = <TValue>(
  track: ValueTrack<TValue>,
  queryTime: number,
  interpolate: (interval: SampleInterval) => readonly TValue[],
): readonly TValue[] => {
  const { times, values, stride } = track;
  const right = countStarted(times, queryTime);
  if (right === ZERO) {
    return sliceAt(values, ZERO, stride);
  }
  if (right === times.length) {
    return sliceAt(values, right - ONE, stride);
  }
  const start = times[right - ONE] ?? ZERO;
  const end = times[right] ?? ZERO;
  return interpolate({ right, start, end, weight: (queryTime - start) / (end - start) });
};

export const sampleDiscrete = <TValue>(
  track: ValueTrack<TValue>,
  queryTime: number,
): readonly TValue[] =>
  sampleInterpolated(track, queryTime, ({ right }) =>
    sliceAt(track.values, right - ONE, track.stride),
  );

const blendLinear = (track: SampleTrack, { right, weight }: SampleInterval): readonly number[] => {
  const { values, stride } = track;
  const end = right * stride;
  const start = end - stride;
  return EffArray.makeBy(
    stride,
    (index) =>
      (values[start + index] ?? ZERO) * (ONE - weight) + (values[end + index] ?? ZERO) * weight,
  );
};

export const sampleLinear = (track: SampleTrack, queryTime: number): readonly number[] =>
  sampleInterpolated(track, queryTime, (interval) => blendLinear(track, interval));

/** @hime5 effect-three.math.interpolants.neighbour */
interface CubicNeighbour {
  readonly index: number;
  readonly time: number;
}

const previousKey = (track: CubicTrack, { right, start, end }: SampleInterval): CubicNeighbour => {
  const { times, endingStart } = track;
  if (right > ONE) {
    return { index: right - TWO, time: times[right - TWO] ?? ZERO };
  }
  if (endingStart === "zero-slope") {
    return { index: right, time: TWO * start - end };
  }
  if (endingStart === "wrap-around") {
    const index = times.length - TWO;
    return { index, time: start + (times[index] ?? ZERO) - (times[index + ONE] ?? ZERO) };
  }
  return { index: right, time: end };
};

const nextKey = (track: CubicTrack, { right, start, end }: SampleInterval): CubicNeighbour => {
  const { times, endingEnd } = track;
  if (right + ONE < times.length) {
    return { index: right + ONE, time: times[right + ONE] ?? ZERO };
  }
  if (endingEnd === "zero-slope") {
    return { index: right, time: TWO * end - start };
  }
  if (endingEnd === "wrap-around") {
    return { index: ONE, time: end + (times[ONE] ?? ZERO) - (times[ZERO] ?? ZERO) };
  }
  return { index: right - ONE, time: start };
};

const cubicWeights = (
  param: number,
  before: number,
  after: number,
): readonly [number, number, number, number] => {
  const square = param * param;
  const cube = square * param;
  return [
    -before * cube + TWO * before * square - before * param,
    (ONE + before) * cube + (-(ONE + HALF) - TWO * before) * square + (before - HALF) * param + ONE,
    (-ONE - after) * cube + (ONE + HALF + after) * square + HALF * param,
    after * cube - after * square,
  ];
};

const blendCubic = (track: CubicTrack, interval: SampleInterval): readonly number[] => {
  const { values, stride } = track;
  const { right, start, end, weight } = interval;
  const previous = previousKey(track, interval);
  const next = nextKey(track, interval);
  const halfSpan = (end - start) * HALF;
  const weights = cubicWeights(
    weight,
    halfSpan / (start - previous.time),
    halfSpan / (next.time - end),
  );
  const keys = [previous.index, right - ONE, right, next.index] as const;
  return EffArray.makeBy(stride, (channel) => {
    let sum = ZERO;
    for (const [slot, key] of keys.entries()) {
      sum += (weights[slot] ?? ZERO) * (values[key * stride + channel] ?? ZERO);
    }
    return sum;
  });
};

export const sampleCubic = (track: CubicTrack, queryTime: number): readonly number[] =>
  sampleInterpolated(track, queryTime, (interval) => blendCubic(track, interval));

/** @hime5 effect-three.math.interpolants.bezier-controls */
type BezierControls = readonly [number, number, number, number];

const bezierValue = (param: number, [first, second, third, last]: BezierControls): number => {
  const rest = ONE - param;
  return (
    rest * rest * rest * first +
    THREE * rest * rest * param * second +
    THREE * rest * param * param * third +
    param * param * param * last
  );
};

const bezierSlope = (param: number, [first, second, third, last]: BezierControls): number => {
  const rest = ONE - param;
  return (
    THREE * rest * rest * (second - first) +
    SIX * rest * param * (third - second) +
    THREE * param * param * (last - third)
  );
};

const solveBezier = (time: number, controls: BezierControls): number => {
  const [first] = controls;
  const last = controls[THREE];
  let param = (time - first) / (last - first);
  for (let round = ZERO; round < NEWTON.rounds; round += ONE) {
    const error = bezierValue(param, controls) - time;
    const slope = bezierSlope(param, controls);
    if (Math.abs(error) < NEWTON.threshold || Math.abs(slope) < NEWTON.threshold) {
      return param;
    }
    param = EffNumber.clamp(param - error / slope, { minimum: ZERO, maximum: ONE });
  }
  return param;
};

const blendBezier = (
  track: SampleTrack,
  tangents: Readonly<{ incoming: readonly number[]; outgoing: readonly number[] }>,
  { right, start, end, weight }: SampleInterval,
): readonly number[] => {
  const { values, stride } = track;
  const { incoming, outgoing } = tangents;
  const time = start + weight * (end - start);
  return EffArray.makeBy(stride, (channel) => {
    const leaving = ((right - ONE) * stride + channel) * TWO;
    const arriving = (right * stride + channel) * TWO;
    const param = solveBezier(time, [
      start,
      outgoing[leaving] ?? ZERO,
      incoming[arriving] ?? ZERO,
      end,
    ]);
    return bezierValue(param, [
      values[(right - ONE) * stride + channel] ?? ZERO,
      outgoing[leaving + ONE] ?? ZERO,
      incoming[arriving + ONE] ?? ZERO,
      values[right * stride + channel] ?? ZERO,
    ]);
  });
};

export const sampleBezier = (track: BezierTrack, queryTime: number): readonly number[] => {
  const tangents = Option.all({
    incoming: Option.fromUndefinedOr(track.inTangents),
    outgoing: Option.fromUndefinedOr(track.outTangents),
  });
  if (Option.isNone(tangents)) {
    return sampleLinear(track, queryTime);
  }
  return sampleInterpolated(track, queryTime, (interval) =>
    blendBezier(track, tangents.value, interval),
  );
};

const readQuatAt = (values: readonly number[], offset: number): Quat => ({
  x: values[offset] ?? ZERO,
  y: values[offset + ONE] ?? ZERO,
  zz: values[offset + TWO] ?? ZERO,
  ww: values[offset + THREE] ?? ONE,
});

export const slerpComponents = (
  from: readonly number[],
  to: readonly number[],
  weight: number,
): readonly number[] => {
  const start = readQuatAt(from, ZERO);
  const end = readQuatAt(to, ZERO);
  const isStill =
    start.x === end.x && start.y === end.y && start.zz === end.zz && start.ww === end.ww;
  if (isStill) {
    return [start.x, start.y, start.zz, start.ww];
  }
  const turned = quatSlerp(start, end, weight);
  return [turned.x, turned.y, turned.zz, turned.ww];
};

export const sampleQuaternionLinear = (track: SampleTrack, queryTime: number): readonly number[] =>
  sampleInterpolated(track, queryTime, ({ right, weight }) => {
    const { values, stride } = track;
    const turns = EffArray.makeBy(Math.floor(stride / FOUR), (index) => {
      const end = right * stride + index * FOUR;
      const start = end - stride;
      return slerpComponents(
        values.slice(start, start + FOUR),
        values.slice(end, end + FOUR),
        weight,
      );
    });
    return EffArray.flatten(turns);
  });

const hermiteWeights = (param: number): readonly [number, number, number, number] => {
  const square = param * param;
  const cube = square * param;
  return [
    cube - square,
    -TWO * cube + THREE * square,
    cube - TWO * square + param,
    TWO * cube - THREE * square + ONE,
  ];
};

const blendSpline = (
  track: SampleTrack,
  { right, start, end, weight }: SampleInterval,
): readonly number[] => {
  const channels = track.stride / THREE;
  const [arriving, next, leaving, current] = hermiteWeights(weight);
  const span = end - start;
  return EffArray.makeBy(channels, (channel) => {
    const at = (key: number, part: number): number =>
      track.values[key * track.stride + part * channels + channel] ?? ZERO;
    return (
      current * at(right - ONE, ONE) +
      leaving * span * at(right - ONE, TWO) +
      next * at(right, ONE) +
      arriving * span * at(right, ZERO)
    );
  });
};

export const sampleCubicSpline = (track: SampleTrack, queryTime: number): readonly number[] => {
  const channels = track.stride / THREE;
  const sampled = sampleInterpolated(track, queryTime, (interval) => blendSpline(track, interval));
  if (sampled.length === channels) {
    return sampled;
  }
  return sampled.slice(channels, channels * TWO);
};

export const sampleQuaternionCubicSpline = (
  track: SampleTrack,
  queryTime: number,
): readonly number[] => {
  const turned = quatNormalize(readQuatAt(sampleCubicSpline(track, queryTime), ZERO));
  return [turned.x, turned.y, turned.zz, turned.ww];
};
