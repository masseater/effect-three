import {
  CUBE_FACES,
  CUBIC_WEIGHT,
  MIDPOINT,
  NOTHING,
  PAIR_SIZE,
  STEP,
  TWICE,
  VEC2_SIZE,
  VEC3_SIZE,
  VEC4_SIZE,
  WHOLE,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Array as EffArray, Number as EffNumber, Option } from "effect";

import type { Quat } from "./contract.ts";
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
  let low = 0;
  let high = times.length;
  while (low < high) {
    const mid = Math.floor((low + high) / TWICE);
    if (queryTime < (times[mid] ?? NOTHING)) {
      high = mid;
    } else {
      low = mid + STEP;
    }
  }
  return low;
};

const sliceAt = <TValue>(values: readonly TValue[], index: number, stride: number): TValue[] =>
  values.slice(index * stride, (index + STEP) * stride);

export const sampleInterpolated = <TValue>(
  track: ValueTrack<TValue>,
  queryTime: number,
  interpolate: (interval: SampleInterval) => readonly TValue[],
): readonly TValue[] => {
  const { times, values, stride } = track;
  const right = countStarted(times, queryTime);
  if (right === NOTHING) {
    return sliceAt(values, NOTHING, stride);
  }
  if (right === times.length) {
    return sliceAt(values, right - STEP, stride);
  }
  const start = times[right - STEP] ?? NOTHING;
  const end = times[right] ?? NOTHING;
  return interpolate({ right, start, end, weight: (queryTime - start) / (end - start) });
};

export const sampleDiscrete = <TValue>(
  track: ValueTrack<TValue>,
  queryTime: number,
): readonly TValue[] =>
  sampleInterpolated(track, queryTime, ({ right }) =>
    sliceAt(track.values, right - STEP, track.stride),
  );

const blendLinear = (track: SampleTrack, { right, weight }: SampleInterval): readonly number[] => {
  const { values, stride } = track;
  const end = right * stride;
  const start = end - stride;
  return EffArray.makeBy(
    stride,
    (index) =>
      (values[start + index] ?? NOTHING) * (WHOLE - weight) +
      (values[end + index] ?? NOTHING) * weight,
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
  if (right > WHOLE) {
    return { index: right - PAIR_SIZE, time: times[right - PAIR_SIZE] ?? NOTHING };
  }
  if (endingStart === "zero-slope") {
    return { index: right, time: TWICE * start - end };
  }
  if (endingStart === "wrap-around") {
    const index = times.length - VEC2_SIZE;
    return {
      index,
      time: start + (times[index] ?? NOTHING) - (times[index + Y_OFFSET] ?? NOTHING),
    };
  }
  return { index: right, time: end };
};

const nextKey = (track: CubicTrack, { right, start, end }: SampleInterval): CubicNeighbour => {
  const { times, endingEnd } = track;
  if (right + STEP < times.length) {
    return { index: right + STEP, time: times[right + Y_OFFSET] ?? NOTHING };
  }
  if (endingEnd === "zero-slope") {
    return { index: right, time: TWICE * end - start };
  }
  if (endingEnd === "wrap-around") {
    return { index: 1, time: end + (times[Y_OFFSET] ?? NOTHING) - (times[X_OFFSET] ?? NOTHING) };
  }
  return { index: right - STEP, time: start };
};

const cubicWeights = (
  param: number,
  before: number,
  after: number,
): readonly [number, number, number, number] => {
  const square = param * param;
  const cube = square * param;
  return [
    -before * cube + TWICE * before * square - before * param,
    (STEP + before) * cube +
      (-(WHOLE + MIDPOINT) - TWICE * before) * square +
      (before - MIDPOINT) * param +
      STEP,
    (-WHOLE - after) * cube + (WHOLE + MIDPOINT + after) * square + MIDPOINT * param,
    after * cube - after * square,
  ];
};

const blendCubic = (track: CubicTrack, interval: SampleInterval): readonly number[] => {
  const { values, stride } = track;
  const { right, start, end, weight } = interval;
  const previous = previousKey(track, interval);
  const next = nextKey(track, interval);
  const halfSpan = (end - start) * MIDPOINT;
  const weights = cubicWeights(
    weight,
    halfSpan / (start - previous.time),
    halfSpan / (next.time - end),
  );
  const keys = [previous.index, right - STEP, right, next.index] as const;
  return EffArray.makeBy(stride, (channel) => {
    let sum = 0;
    for (const [slot, key] of keys.entries()) {
      sum += (weights[slot] ?? NOTHING) * (values[key * stride + channel] ?? NOTHING);
    }
    return sum;
  });
};

export const sampleCubic = (track: CubicTrack, queryTime: number): readonly number[] =>
  sampleInterpolated(track, queryTime, (interval) => blendCubic(track, interval));

/** @hime5 effect-three.math.interpolants.bezier-controls */
type BezierControls = readonly [number, number, number, number];

const bezierValue = (param: number, [first, second, third, last]: BezierControls): number => {
  const rest = WHOLE - param;
  return (
    rest * rest * rest * first +
    CUBIC_WEIGHT * rest * rest * param * second +
    CUBIC_WEIGHT * rest * param * param * third +
    param * param * param * last
  );
};

const bezierSlope = (param: number, [first, second, third, last]: BezierControls): number => {
  const rest = WHOLE - param;
  return (
    CUBIC_WEIGHT * rest * rest * (second - first) +
    CUBE_FACES * rest * param * (third - second) +
    CUBIC_WEIGHT * param * param * (last - third)
  );
};

const solveBezier = (time: number, controls: BezierControls): number => {
  const [first] = controls;
  const last = controls[W_OFFSET];
  let param = (time - first) / (last - first);
  for (let round = 0; round < NEWTON.rounds; round += STEP) {
    const error = bezierValue(param, controls) - time;
    const slope = bezierSlope(param, controls);
    if (Math.abs(error) < NEWTON.threshold || Math.abs(slope) < NEWTON.threshold) {
      return param;
    }
    param = EffNumber.clamp(param - error / slope, { minimum: 0, maximum: 1 });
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
    const leaving = ((right - STEP) * stride + channel) * TWICE;
    const arriving = (right * stride + channel) * TWICE;
    const param = solveBezier(time, [
      start,
      outgoing[leaving] ?? NOTHING,
      incoming[arriving] ?? NOTHING,
      end,
    ]);
    return bezierValue(param, [
      values[(right - STEP) * stride + channel] ?? NOTHING,
      outgoing[leaving + Y_OFFSET] ?? NOTHING,
      incoming[arriving + Y_OFFSET] ?? NOTHING,
      values[right * stride + channel] ?? NOTHING,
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
  x: values[offset] ?? NOTHING,
  y: values[offset + Y_OFFSET] ?? NOTHING,
  zz: values[offset + Z_OFFSET] ?? NOTHING,
  ww: values[offset + W_OFFSET] ?? WHOLE,
});

export const slerpComponents = (
  from: readonly number[],
  to: readonly number[],
  weight: number,
): readonly number[] => {
  const start = readQuatAt(from, NOTHING);
  const end = readQuatAt(to, NOTHING);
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
    const turns = EffArray.makeBy(Math.floor(stride / VEC4_SIZE), (index) => {
      const end = right * stride + index * VEC4_SIZE;
      const start = end - stride;
      return slerpComponents(
        values.slice(start, start + VEC4_SIZE),
        values.slice(end, end + VEC4_SIZE),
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
    -TWICE * cube + CUBIC_WEIGHT * square,
    cube - TWICE * square + param,
    TWICE * cube - CUBIC_WEIGHT * square + STEP,
  ];
};

const blendSpline = (
  track: SampleTrack,
  { right, start, end, weight }: SampleInterval,
): readonly number[] => {
  const channels = track.stride / VEC3_SIZE;
  const [arriving, next, leaving, current] = hermiteWeights(weight);
  const span = end - start;
  return EffArray.makeBy(channels, (channel) => {
    const at = (key: number, part: number): number =>
      track.values[key * track.stride + part * channels + channel] ?? NOTHING;
    return (
      current * at(right - STEP, WHOLE) +
      leaving * span * at(right - STEP, VEC2_SIZE) +
      next * at(right, WHOLE) +
      arriving * span * at(right, NOTHING)
    );
  });
};

export const sampleCubicSpline = (track: SampleTrack, queryTime: number): readonly number[] => {
  const channels = track.stride / VEC3_SIZE;
  const sampled = sampleInterpolated(track, queryTime, (interval) => blendSpline(track, interval));
  if (sampled.length === channels) {
    return sampled;
  }
  return sampled.slice(channels, channels * TWICE);
};

export const sampleQuaternionCubicSpline = (
  track: SampleTrack,
  queryTime: number,
): readonly number[] => {
  const turned = quatNormalize(readQuatAt(sampleCubicSpline(track, queryTime), NOTHING));
  return [turned.x, turned.y, turned.zz, turned.ww];
};
