import { FOUR, ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { quatNormalize, quatSlerp } from "@effect-three/math/math";
import { Number as EffNumber } from "effect";

import type { InterpolationMode, KeyframeTrackDescriptor, KeyframeTrackKind } from "#/types.ts";

/** @hime5 effect-three.runtime.animation.half */
const HALF = 0.5;

const makeNumericTrack = (
  kind: KeyframeTrackKind,
  spec: Readonly<{
    name: string;
    times: readonly number[];
    values: readonly number[];
    valueSize: number;
    interpolation?: InterpolationMode;
  }>,
): KeyframeTrackDescriptor => ({
  name: spec.name,
  kind,
  times: [...spec.times],
  values: [...spec.values],
  stringValues: [],
  valueSize: Math.max(ONE, Math.trunc(spec.valueSize)),
  interpolation: spec.interpolation ?? "linear",
});

export const numberKeyframeTrack = (
  name: string,
  times: readonly number[],
  spec: Readonly<{ values: readonly number[]; interpolation?: InterpolationMode }>,
): KeyframeTrackDescriptor =>
  makeNumericTrack("number", {
    name,
    times,
    values: spec.values,
    valueSize: ONE,
    interpolation: spec.interpolation ?? "linear",
  });

export const vectorKeyframeTrack = (
  name: string,
  times: readonly number[],
  spec: Readonly<{ values: readonly number[]; interpolation?: InterpolationMode }>,
): KeyframeTrackDescriptor =>
  makeNumericTrack("vector", {
    name,
    times,
    values: spec.values,
    valueSize: THREE,
    interpolation: spec.interpolation ?? "linear",
  });

export const quaternionKeyframeTrack = (
  name: string,
  times: readonly number[],
  spec: Readonly<{ values: readonly number[]; interpolation?: InterpolationMode }>,
): KeyframeTrackDescriptor =>
  makeNumericTrack("quaternion", {
    name,
    times,
    values: spec.values,
    valueSize: FOUR,
    interpolation: spec.interpolation ?? "linear",
  });

export const colorKeyframeTrack = (
  name: string,
  times: readonly number[],
  spec: Readonly<{ values: readonly number[]; interpolation?: InterpolationMode }>,
): KeyframeTrackDescriptor =>
  makeNumericTrack("color", {
    name,
    times,
    values: spec.values,
    valueSize: THREE,
    interpolation: spec.interpolation ?? "linear",
  });

export const booleanKeyframeTrack = (
  name: string,
  times: readonly number[],
  values: readonly boolean[],
): KeyframeTrackDescriptor => {
  const numeric: number[] = [];
  for (const flag of values) {
    numeric.push(Number(flag));
  }
  return makeNumericTrack("boolean", {
    name,
    times,
    values: numeric,
    valueSize: ONE,
    interpolation: "discrete",
  });
};

export const stringKeyframeTrack = (
  name: string,
  times: readonly number[],
  values: readonly string[],
): KeyframeTrackDescriptor => ({
  name,
  kind: "string",
  times: [...times],
  values: [],
  stringValues: [...values],
  valueSize: ONE,
  interpolation: "discrete",
});

const readSlice = (
  values: readonly number[],
  frameIndex: number,
  stride: number,
): readonly number[] => {
  const out: number[] = [];
  const base = frameIndex * stride;
  for (let comp = ZERO; comp < stride; comp += ONE) {
    out.push(values[base + comp] ?? ZERO);
  }
  return out;
};

const findSegmentIndex = (times: readonly number[], time: number): number => {
  let idx = ZERO;
  while (idx + ONE < times.length && (times[idx + ONE] ?? ZERO) <= time) {
    idx += ONE;
  }
  return EffNumber.clamp(idx, { minimum: ZERO, maximum: Math.max(ZERO, times.length - TWO) });
};

const evalQuatSegment = (
  track: KeyframeTrackDescriptor,
  seg: number,
  alpha: number,
): readonly number[] => {
  const start = readSlice(track.values, seg, FOUR);
  const finish = readSlice(track.values, seg + ONE, FOUR);
  const qa = quatNormalize({
    x: start[ZERO] ?? ZERO,
    y: start[ONE] ?? ZERO,
    zz: start[TWO] ?? ZERO,
    ww: start[THREE] ?? ONE,
  });
  const qb = quatNormalize({
    x: finish[ZERO] ?? ZERO,
    y: finish[ONE] ?? ZERO,
    zz: finish[TWO] ?? ZERO,
    ww: finish[THREE] ?? ONE,
  });
  const blended = quatSlerp(qa, qb, alpha);
  return [blended.x, blended.y, blended.zz, blended.ww];
};

/** @hime5 effect-three.runtime.animation.cubic-basis */
interface CubicBasisMeta {
  readonly iPrev: number;
  readonly i0: number;
  readonly i1: number;
  readonly iNext: number;
  readonly sP: number;
  readonly s0: number;
  readonly s1: number;
  readonly sN: number;
}

const prevSample = (
  times: readonly number[],
  seg: number,
): Readonly<{ iPrev: number; tPrev: number }> => {
  if (seg === ZERO) {
    const idx = seg + ONE;
    return { iPrev: idx, tPrev: times[idx] ?? ZERO };
  }
  const idx = seg - ONE;
  return { iPrev: idx, tPrev: times[idx] ?? ZERO };
};

const nextSample = (
  times: readonly number[],
  seg: number,
): Readonly<{ iNext: number; tNext: number }> => {
  const i1 = seg + ONE;
  if (i1 + ONE >= times.length) {
    return { iNext: seg, tNext: times[seg] ?? ZERO };
  }
  const idx = i1 + ONE;
  return { iNext: idx, tNext: times[idx] ?? ZERO };
};

const safeSpan = (num: number, den: number): number => {
  if (Math.abs(den) <= Number.EPSILON) {
    return ZERO;
  }
  return num / den;
};

const cubicWeights = (
  param: number,
  wP: number,
  wN: number,
): Readonly<{ sP: number; s0: number; s1: number; sN: number }> => {
  const sq = param * param;
  const cu = sq * param;
  return {
    sP: -wP * cu + TWO * wP * sq - wP * param,
    s0: (ONE + wP) * cu + (-(ONE + HALF) - TWO * wP) * sq + (-HALF + wP) * param + ONE,
    s1: (-ONE - wN) * cu + (ONE + HALF + wN) * sq + HALF * param,
    sN: wN * cu - wN * sq,
  };
};

const buildCubicBasis = (times: readonly number[], seg: number, param: number): CubicBasisMeta => {
  const i0 = seg;
  const i1 = seg + ONE;
  const t0 = times[i0] ?? ZERO;
  const t1 = times[i1] ?? t0;
  const prev = prevSample(times, seg);
  const next = nextSample(times, seg);
  const halfDt = (t1 - t0) * HALF;
  const weights = cubicWeights(
    param,
    safeSpan(halfDt, t0 - prev.tPrev),
    safeSpan(halfDt, next.tNext - t1),
  );
  return { iPrev: prev.iPrev, i0, i1, iNext: next.iNext, ...weights };
};

const evalCubicComponent = (
  track: KeyframeTrackDescriptor,
  basis: CubicBasisMeta,
  comp: number,
): number => {
  const stride = track.valueSize;
  const vP = track.values[basis.iPrev * stride + comp] ?? ZERO;
  const v0 = track.values[basis.i0 * stride + comp] ?? ZERO;
  const v1 = track.values[basis.i1 * stride + comp] ?? ZERO;
  const vN = track.values[basis.iNext * stride + comp] ?? ZERO;
  return basis.sP * vP + basis.s0 * v0 + basis.s1 * v1 + basis.sN * vN;
};

const normalizeQuatSlice = (values: readonly number[]): readonly number[] => {
  const qNorm = quatNormalize({
    x: values[ZERO] ?? ZERO,
    y: values[ONE] ?? ZERO,
    zz: values[TWO] ?? ZERO,
    ww: values[THREE] ?? ONE,
  });
  return [qNorm.x, qNorm.y, qNorm.zz, qNorm.ww];
};

const evalSmoothSegment = (
  track: KeyframeTrackDescriptor,
  seg: number,
  alpha: number,
): readonly number[] => {
  const basis = buildCubicBasis(track.times, seg, alpha);
  const out: number[] = [];
  for (let comp = ZERO; comp < track.valueSize; comp += ONE) {
    out.push(evalCubicComponent(track, basis, comp));
  }
  if (track.kind === "quaternion") {
    return normalizeQuatSlice(out);
  }
  return out;
};

const evalLinearSegment = (
  track: KeyframeTrackDescriptor,
  seg: number,
  alpha: number,
): readonly number[] => {
  const start = readSlice(track.values, seg, track.valueSize);
  const finish = readSlice(track.values, seg + ONE, track.valueSize);
  const out: number[] = [];
  for (let comp = ZERO; comp < track.valueSize; comp += ONE) {
    const left = start[comp] ?? ZERO;
    const right = finish[comp] ?? ZERO;
    out.push(left + (right - left) * alpha);
  }
  return out;
};

const evalTrackSegment = (
  track: KeyframeTrackDescriptor,
  seg: number,
  time: number,
): readonly number[] => {
  if (track.interpolation === "discrete") {
    return readSlice(track.values, seg, track.valueSize);
  }
  const t0 = track.times[seg] ?? ZERO;
  const t1 = track.times[seg + ONE] ?? t0;
  const alpha = EffNumber.clamp((time - t0) / Math.max(Number.EPSILON, t1 - t0), {
    minimum: ZERO,
    maximum: ONE,
  });
  if (track.interpolation === "cubic-spline") {
    return evalSmoothSegment(track, seg, alpha);
  }
  if (track.kind === "quaternion") {
    return evalQuatSegment(track, seg, alpha);
  }
  return evalLinearSegment(track, seg, alpha);
};

export const evaluateKeyframeTrackAt = (
  track: KeyframeTrackDescriptor,
  time: number,
): readonly number[] => {
  if (track.times.length === ZERO) {
    return [];
  }
  const firstTime = track.times[ZERO] ?? ZERO;
  const lastIdx = track.times.length - ONE;
  if (track.times.length === ONE || time <= firstTime) {
    return readSlice(track.values, ZERO, track.valueSize);
  }
  if (time >= (track.times[lastIdx] ?? firstTime)) {
    return readSlice(track.values, lastIdx, track.valueSize);
  }
  return evalTrackSegment(track, findSegmentIndex(track.times, time), time);
};

export const evaluateStringTrackAt = (track: KeyframeTrackDescriptor, time: number): string => {
  if (track.times.length === ZERO) {
    return "";
  }
  let chosen = ZERO;
  for (let idx = ZERO; idx < track.times.length; idx += ONE) {
    if ((track.times[idx] ?? ZERO) <= time) {
      chosen = idx;
    }
  }
  return track.stringValues[chosen] ?? "";
};
