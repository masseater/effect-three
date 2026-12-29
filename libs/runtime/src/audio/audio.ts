import { DEG_TO_RAD, ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { vec3Distance, vec3Dot, vec3Normalize, vec3Sub } from "@effect-three/math/math";
import { Number as EffNumber } from "effect";

import type { AudioDistanceModel, Vec3 } from "#/types.ts";

/** @hime5 effect-three.runtime.audio.default-max-dist */
const DEFAULT_MAX_DIST = 10_000;

/** @hime5 effect-three.runtime.audio.default-outer-angle */
const DEFAULT_OUTER_ANGLE = 360;

/** @hime5 effect-three.runtime.audio.half */
const HALF = 0.5;

/** @hime5 effect-three.runtime.audio.band-count */
const BAND_THREE = 3;

/** @hime5 effect-three.runtime.audio.listener */
export interface AudioListenerState {
  readonly position: Vec3;
  readonly forward: Vec3;
  readonly up: Vec3;
  readonly masterVolume: number;
}

/** @hime5 effect-three.runtime.audio.source */
export interface AudioSourceState {
  readonly id: string;
  readonly gain: number;
  readonly playbackRate: number;
  readonly loop: boolean;
  readonly playing: boolean;
}

/** @hime5 effect-three.runtime.audio.positional */
export interface PositionalAudioState {
  readonly source: AudioSourceState;
  readonly position: Vec3;
  readonly orientation: Vec3;
  readonly distanceModel: AudioDistanceModel;
  readonly refDistance: number;
  readonly maxDistance: number;
  readonly rolloffFactor: number;
  readonly coneInnerAngle: number;
  readonly coneOuterAngle: number;
  readonly coneOuterGain: number;
}

export const createAudioListener = (
  position: Vec3,
  orientation: Readonly<{ forward: Vec3; up: Vec3 }>,
  masterVolume = ONE,
): AudioListenerState => ({
  position,
  forward: vec3Normalize(orientation.forward),
  up: vec3Normalize(orientation.up),
  masterVolume: Math.max(ZERO, masterVolume),
});

export const createAudioSource = (
  id: string,
  options: Readonly<Partial<Omit<AudioSourceState, "id">>> = {},
): AudioSourceState => ({
  id,
  gain: Math.max(ZERO, options.gain ?? ONE),
  playbackRate: Math.max(Number.EPSILON, options.playbackRate ?? ONE),
  loop: options.loop ?? false,
  playing: options.playing ?? false,
});

export const createPositionalAudio = (
  source: AudioSourceState,
  position: Vec3,
  options: Readonly<
    Partial<{
      orientation: Vec3;
      distanceModel: AudioDistanceModel;
      refDistance: number;
      maxDistance: number;
      rolloffFactor: number;
      coneInnerAngle: number;
      coneOuterAngle: number;
      coneOuterGain: number;
    }>
  > = {},
): PositionalAudioState => ({
  source,
  position,
  orientation: vec3Normalize(options.orientation ?? { x: ZERO, y: ZERO, zz: ONE }),
  distanceModel: options.distanceModel ?? "inverse",
  refDistance: Math.max(Number.EPSILON, options.refDistance ?? ONE),
  maxDistance: Math.max(Number.EPSILON, options.maxDistance ?? DEFAULT_MAX_DIST),
  rolloffFactor: Math.max(ZERO, options.rolloffFactor ?? ONE),
  coneInnerAngle: EffNumber.clamp(options.coneInnerAngle ?? DEFAULT_OUTER_ANGLE, {
    minimum: ZERO,
    maximum: DEFAULT_OUTER_ANGLE,
  }),
  coneOuterAngle: EffNumber.clamp(options.coneOuterAngle ?? DEFAULT_OUTER_ANGLE, {
    minimum: ZERO,
    maximum: DEFAULT_OUTER_ANGLE,
  }),
  coneOuterGain: EffNumber.clamp(options.coneOuterGain ?? ZERO, { minimum: ZERO, maximum: ONE }),
});

const distanceAttenuation = (audio: PositionalAudioState, dist: number): number => {
  const ref = audio.refDistance;
  const maxD = Math.max(ref, audio.maxDistance);
  const clamped = EffNumber.clamp(dist, { minimum: ref, maximum: maxD });
  if (audio.distanceModel === "linear") {
    return ONE - audio.rolloffFactor * ((clamped - ref) / Math.max(Number.EPSILON, maxD - ref));
  }
  if (audio.distanceModel === "exponential") {
    return (Math.max(dist, ref) / ref) ** -audio.rolloffFactor;
  }
  return ref / (ref + audio.rolloffFactor * (Math.max(dist, ref) - ref));
};

const listenerConeAngleDeg = (
  audio: PositionalAudioState,
  listener: AudioListenerState,
): number => {
  const toListener = vec3Normalize(vec3Sub(listener.position, audio.position));
  const cosAngle = EffNumber.clamp(vec3Dot(audio.orientation, toListener), {
    minimum: -ONE,
    maximum: ONE,
  });
  return Math.acos(cosAngle) / DEG_TO_RAD;
};

const coneGainFromAngle = (audio: PositionalAudioState, angleDeg: number): number => {
  const halfInner = audio.coneInnerAngle * HALF;
  const halfOuter = Math.max(halfInner, audio.coneOuterAngle * HALF);
  if (angleDeg <= halfInner) {
    return ONE;
  }
  if (angleDeg >= halfOuter) {
    return audio.coneOuterGain;
  }
  const frac = (angleDeg - halfInner) / Math.max(Number.EPSILON, halfOuter - halfInner);
  return ONE + (audio.coneOuterGain - ONE) * frac;
};

const coneAttenuation = (audio: PositionalAudioState, listener: AudioListenerState): number => {
  if (vec3Distance(audio.position, listener.position) <= Number.EPSILON) {
    return ONE;
  }
  return coneGainFromAngle(audio, listenerConeAngleDeg(audio, listener));
};

export const evaluatePositionalGain = (
  audio: PositionalAudioState,
  listener: AudioListenerState,
): number => {
  const dist = vec3Distance(audio.position, listener.position);
  const atten = Math.max(ZERO, distanceAttenuation(audio, dist));
  return listener.masterVolume * audio.source.gain * atten * coneAttenuation(audio, listener);
};

/** @hime5 effect-three.runtime.audio.band-accumulator */
interface BandAccumulator {
  readonly total: number;
  readonly peak: number;
  readonly sums: readonly [number, number, number];
  readonly counts: readonly [number, number, number];
}

const bumpBand = (
  triple: readonly [number, number, number],
  band: number,
  delta: number,
): readonly [number, number, number] => {
  if (band === ZERO) {
    return [triple[ZERO] + delta, triple[ONE], triple[TWO]];
  }
  if (band === ONE) {
    return [triple[ZERO], triple[ONE] + delta, triple[TWO]];
  }
  return [triple[ZERO], triple[ONE], triple[TWO] + delta];
};

const addBinToBand = (acc: BandAccumulator, val: number, band: number): BandAccumulator => ({
  total: acc.total + val,
  peak: Math.max(acc.peak, val),
  sums: bumpBand(acc.sums, band, val),
  counts: bumpBand(acc.counts, band, ONE),
});

const accumulateBands = (bins: Uint8Array): BandAccumulator => {
  const third = Math.max(ONE, Math.floor(bins.length / BAND_THREE));
  let acc: BandAccumulator = {
    total: ZERO,
    peak: ZERO,
    sums: [ZERO, ZERO, ZERO],
    counts: [ZERO, ZERO, ZERO],
  };
  for (let idx = ZERO; idx < bins.length; idx += ONE) {
    const val = bins[idx] ?? ZERO;
    acc = addBinToBand(acc, val, Math.min(TWO, Math.floor(idx / third)));
  }
  return acc;
};

export const computeAudioFrequencySummary = (
  bins: Uint8Array,
): Readonly<{ average: number; peak: number; bandAverages: readonly [number, number, number] }> => {
  const { total, peak, sums, counts } = accumulateBands(bins);
  return {
    average: total / Math.max(ONE, bins.length),
    peak,
    bandAverages: [
      sums[ZERO] / Math.max(ONE, counts[ZERO]),
      sums[ONE] / Math.max(ONE, counts[ONE]),
      sums[TWO] / Math.max(ONE, counts[TWO]),
    ],
  };
};
