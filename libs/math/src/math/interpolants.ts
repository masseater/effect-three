import { FOUR, ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { Option } from "effect";

import type { Quat } from "#/types.ts";

import { quatSlerp } from "./rotation.ts";

/** @hime5 effect-three.math.interpolants.track */
interface SampleTrack {
  readonly times: readonly number[];
  readonly values: readonly number[];
  readonly stride: number;
}

const findInterval = (times: readonly number[], queryTime: number): number => {
  let low = ZERO;
  let high = times.length - ONE;
  if (high <= ZERO) {
    return ZERO;
  }
  while (low + ONE < high) {
    const mid = Math.floor((low + high) / TWO);
    if ((times[mid] ?? ZERO) <= queryTime) {
      low = mid;
    } else {
      high = mid;
    }
  }
  return low;
};

const intervalWeight = (times: readonly number[], left: number, queryTime: number): number => {
  const t0 = times[left] ?? ZERO;
  const t1 = times[left + ONE] ?? t0;
  if (t1 === t0) {
    return ZERO;
  }
  return (queryTime - t0) / (t1 - t0);
};

const clampedSlice = (
  track: SampleTrack,
  queryTime: number,
  offset: number,
): Option.Option<readonly number[]> => {
  const { times, values, stride } = track;
  const count = times.length;
  if (count === ZERO) {
    return Option.some([]);
  }
  if (queryTime <= (times[ZERO] ?? ZERO)) {
    return Option.some(values.slice(offset, offset + stride));
  }
  if (queryTime >= (times[count - ONE] ?? ZERO)) {
    const start = (count - ONE) * (stride + offset * TWO) + offset;
    return Option.some(values.slice(start, start + stride));
  }
  return Option.none();
};

const sampleAtInterval = (
  track: SampleTrack,
  queryTime: number,
  evaluate: (left: number) => readonly number[],
): readonly number[] => {
  const clamped = clampedSlice(track, queryTime, ZERO);
  if (Option.isSome(clamped)) {
    return clamped.value;
  }
  return evaluate(findInterval(track.times, queryTime));
};

export const sampleLinear = (track: SampleTrack, queryTime: number): readonly number[] =>
  sampleAtInterval(track, queryTime, (left) => {
    const { times, values, stride } = track;
    const weight = intervalWeight(times, left, queryTime);
    const invWeight = ONE - weight;
    const offset0 = left * stride;
    const offset1 = (left + ONE) * stride;
    const out: number[] = [];
    for (let index = ZERO; index < stride; index += ONE) {
      const v0 = values[offset0 + index] ?? ZERO;
      out.push(v0 * invWeight + (values[offset1 + index] ?? v0) * weight);
    }
    return out;
  });

export const sampleDiscrete = (track: SampleTrack, queryTime: number): readonly number[] =>
  sampleAtInterval(track, queryTime, (left) => {
    const start = left * track.stride;
    return track.values.slice(start, start + track.stride);
  });

const hermiteWeights = (param: number): readonly [number, number, number, number] => {
  const p2 = param * param;
  const p3 = p2 * param;
  return [TWO * p3 - THREE * p2 + ONE, p3 - TWO * p2 + param, -TWO * p3 + THREE * p2, p3 - p2];
};

const evalHermiteChannel = (
  values: readonly number[],
  bases: Readonly<{ base0: number; base1: number; stride: number; index: number; dt: number }>,
  weights: readonly [number, number, number, number],
): number => {
  const [h00, h10, h01, h11] = weights;
  const { base0, base1, stride, index, dt } = bases;
  return (
    h00 * (values[base0 + stride + index] ?? ZERO) +
    h10 * (values[base0 + stride * TWO + index] ?? ZERO) * dt +
    h01 * (values[base1 + stride + index] ?? ZERO) +
    h11 * (values[base1 + index] ?? ZERO) * dt
  );
};

const cubicSpan = (
  times: readonly number[],
  left: number,
  queryTime: number,
): Readonly<{ dt: number; weights: readonly [number, number, number, number] }> => {
  const t0 = times[left] ?? ZERO;
  const dt = (times[left + ONE] ?? t0) - t0;
  let param = ZERO;
  if (dt !== ZERO) {
    param = (queryTime - t0) / dt;
  }
  return { dt, weights: hermiteWeights(param) };
};

export const sampleCubic = (track: SampleTrack, queryTime: number): readonly number[] => {
  const clamped = clampedSlice(track, queryTime, track.stride);
  if (Option.isSome(clamped)) {
    return clamped.value;
  }
  const left = findInterval(track.times, queryTime);
  const { dt, weights } = cubicSpan(track.times, left, queryTime);
  const blockSize = track.stride * THREE;
  const out: number[] = [];
  for (let index = ZERO; index < track.stride; index += ONE) {
    out.push(
      evalHermiteChannel(
        track.values,
        {
          base0: left * blockSize,
          base1: (left + ONE) * blockSize,
          stride: track.stride,
          index,
          dt,
        },
        weights,
      ),
    );
  }
  return out;
};

const readQuatAt = (values: readonly number[], frame: number): Quat => {
  const offset = frame * FOUR;
  return {
    x: values[offset] ?? ZERO,
    y: values[offset + ONE] ?? ZERO,
    zz: values[offset + TWO] ?? ZERO,
    ww: values[offset + THREE] ?? ONE,
  };
};

export const sampleQuaternionLinear = (
  times: readonly number[],
  values: readonly number[],
  queryTime: number,
): Quat => {
  const count = times.length;
  if (count === ZERO) {
    return { x: ZERO, y: ZERO, zz: ZERO, ww: ONE };
  }
  if (queryTime <= (times[ZERO] ?? ZERO)) {
    return readQuatAt(values, ZERO);
  }
  if (queryTime >= (times[count - ONE] ?? ZERO)) {
    return readQuatAt(values, count - ONE);
  }
  const left = findInterval(times, queryTime);
  const weight = intervalWeight(times, left, queryTime);
  return quatSlerp(readQuatAt(values, left), readQuatAt(values, left + ONE), weight);
};
