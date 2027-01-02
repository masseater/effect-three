import { vec3Distance, vec3Dot, vec3Normalize, vec3Sub } from "@effect-three/math/math";
import { DEG_TO_RAD } from "@effect-three/numbers";
import { Number as EffNumber } from "effect";

import type { Vec3 } from "#/types.ts";

import type { AudioDistanceModel } from "./contract.ts";

/** @hime5 effect-three.runtime.audio.midpoint */
const MIDPOINT = 0.5;

/** @hime5 effect-three.runtime.audio.nothing */
const NOTHING = 0;

/** @hime5 effect-three.runtime.audio.step */
const STEP = 1;

/** @hime5 effect-three.runtime.audio.vec2-size */
const VEC2_SIZE = 2;

/** @hime5 effect-three.runtime.audio.whole */
const WHOLE = 1;

/** @hime5 effect-three.runtime.audio.x-offset */
const X_OFFSET = 0;

/** @hime5 effect-three.runtime.audio.y-offset */
const Y_OFFSET = 1;

/** @hime5 effect-three.runtime.audio.z-offset */
const Z_OFFSET = 2;

/** @hime5 effect-three.runtime.audio.default-max-dist */
const DEFAULT_MAX_DIST = 10_000;

/** @hime5 effect-three.runtime.audio.default-outer-angle */
const DEFAULT_OUTER_ANGLE = 360;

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
  masterVolume = WHOLE,
): AudioListenerState => ({
  position,
  forward: vec3Normalize(orientation.forward),
  up: vec3Normalize(orientation.up),
  masterVolume: Math.max(NOTHING, masterVolume),
});

export const createAudioSource = (
  id: string,
  options: Readonly<Partial<Omit<AudioSourceState, "id">>> = {},
): AudioSourceState => ({
  id,
  gain: Math.max(NOTHING, options.gain ?? WHOLE),
  playbackRate: Math.max(Number.EPSILON, options.playbackRate ?? WHOLE),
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
  orientation: vec3Normalize(options.orientation ?? { x: 0, y: 0, zz: 1 }),
  distanceModel: options.distanceModel ?? "inverse",
  refDistance: Math.max(Number.EPSILON, options.refDistance ?? WHOLE),
  maxDistance: Math.max(Number.EPSILON, options.maxDistance ?? DEFAULT_MAX_DIST),
  rolloffFactor: Math.max(NOTHING, options.rolloffFactor ?? WHOLE),
  coneInnerAngle: EffNumber.clamp(options.coneInnerAngle ?? DEFAULT_OUTER_ANGLE, {
    minimum: 0,
    maximum: DEFAULT_OUTER_ANGLE,
  }),
  coneOuterAngle: EffNumber.clamp(options.coneOuterAngle ?? DEFAULT_OUTER_ANGLE, {
    minimum: 0,
    maximum: DEFAULT_OUTER_ANGLE,
  }),
  coneOuterGain: EffNumber.clamp(options.coneOuterGain ?? NOTHING, { minimum: 0, maximum: 1 }),
});

const distanceAttenuation = (audio: PositionalAudioState, dist: number): number => {
  const ref = audio.refDistance;
  const maxD = Math.max(ref, audio.maxDistance);
  const clamped = EffNumber.clamp(dist, { minimum: ref, maximum: maxD });
  if (audio.distanceModel === "linear") {
    return WHOLE - audio.rolloffFactor * ((clamped - ref) / Math.max(Number.EPSILON, maxD - ref));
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
    minimum: -WHOLE,
    maximum: 1,
  });
  return Math.acos(cosAngle) / DEG_TO_RAD;
};

const coneGainFromAngle = (audio: PositionalAudioState, angleDeg: number): number => {
  const halfInner = audio.coneInnerAngle * MIDPOINT;
  const halfOuter = Math.max(halfInner, audio.coneOuterAngle * MIDPOINT);
  if (angleDeg <= halfInner) {
    return WHOLE;
  }
  if (angleDeg >= halfOuter) {
    return audio.coneOuterGain;
  }
  const frac = (angleDeg - halfInner) / Math.max(Number.EPSILON, halfOuter - halfInner);
  return STEP + (audio.coneOuterGain - STEP) * frac;
};

const coneAttenuation = (audio: PositionalAudioState, listener: AudioListenerState): number => {
  if (vec3Distance(audio.position, listener.position) <= Number.EPSILON) {
    return WHOLE;
  }
  return coneGainFromAngle(audio, listenerConeAngleDeg(audio, listener));
};

export const evaluatePositionalGain = (
  audio: PositionalAudioState,
  listener: AudioListenerState,
): number => {
  const dist = vec3Distance(audio.position, listener.position);
  const atten = Math.max(NOTHING, distanceAttenuation(audio, dist));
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
  if (band === NOTHING) {
    return [triple[X_OFFSET] + delta, triple[Y_OFFSET], triple[Z_OFFSET]];
  }
  if (band === WHOLE) {
    return [triple[X_OFFSET], triple[Y_OFFSET] + delta, triple[Z_OFFSET]];
  }
  return [triple[X_OFFSET], triple[Y_OFFSET], triple[Z_OFFSET] + delta];
};

const addBinToBand = (acc: BandAccumulator, val: number, band: number): BandAccumulator => ({
  total: acc.total + val,
  peak: Math.max(acc.peak, val),
  sums: bumpBand(acc.sums, band, val),
  counts: bumpBand(acc.counts, band, WHOLE),
});

const accumulateBands = (bins: Uint8Array): BandAccumulator => {
  const third = Math.max(WHOLE, Math.floor(bins.length / BAND_THREE));
  let acc: BandAccumulator = {
    total: 0,
    peak: 0,
    sums: [NOTHING, NOTHING, NOTHING],
    counts: [NOTHING, NOTHING, NOTHING],
  };
  for (let idx = 0; idx < bins.length; idx += STEP) {
    const val = bins[idx] ?? NOTHING;
    acc = addBinToBand(acc, val, Math.min(VEC2_SIZE, Math.floor(idx / third)));
  }
  return acc;
};

export const computeAudioFrequencySummary = (
  bins: Uint8Array,
): Readonly<{ average: number; peak: number; bandAverages: readonly [number, number, number] }> => {
  const { total, peak, sums, counts } = accumulateBands(bins);
  return {
    average: total / Math.max(WHOLE, bins.length),
    peak,
    bandAverages: [
      sums[X_OFFSET] / Math.max(WHOLE, counts[X_OFFSET]),
      sums[Y_OFFSET] / Math.max(WHOLE, counts[Y_OFFSET]),
      sums[Z_OFFSET] / Math.max(WHOLE, counts[Z_OFFSET]),
    ],
  };
};
