import { NEG_ONE, ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { Number as EffNumber, Predicate } from "effect";

import type {
  AnimationActionState,
  AnimationBlendMode,
  AnimationClipDescriptor,
  AnimationLoopMode,
  AnimationMixerState,
  KeyframeTrackDescriptor,
} from "#/types.ts";

import { evaluateKeyframeTrackAt } from "./tracks.ts";

const computeClipDuration = (tracks: readonly KeyframeTrackDescriptor[]): number => {
  let maxTime = ZERO;
  for (const track of tracks) {
    if (track.times.length > ZERO) {
      maxTime = Math.max(maxTime, track.times[track.times.length - ONE] ?? ZERO);
    }
  }
  return maxTime;
};

export const animationClip = (
  name: string,
  tracks: readonly KeyframeTrackDescriptor[],
  duration = NEG_ONE,
): AnimationClipDescriptor => {
  let resolved = duration;
  if (resolved < ZERO) {
    resolved = computeClipDuration(tracks);
  }
  return { name, duration: resolved, tracks: [...tracks] };
};

const readFrameNumbers = (track: KeyframeTrackDescriptor, frameIdx: number): readonly number[] => {
  if (track.kind === "string") {
    return [];
  }
  const out: number[] = [];
  for (let comp = ZERO; comp < track.valueSize; comp += ONE) {
    out.push(track.values[frameIdx * track.valueSize + comp] ?? ZERO);
  }
  return out;
};

/** @hime5 effect-three.runtime.animation.trimmed-track-data */
interface TrimmedTrackData {
  readonly times: readonly number[];
  readonly values: readonly number[];
  readonly stringValues: readonly string[];
}

const appendStringValue = (
  track: KeyframeTrackDescriptor,
  idx: number,
  prev: readonly string[],
): readonly string[] => {
  if (track.kind === "string") {
    return [...prev, track.stringValues[idx] ?? ""];
  }
  return prev;
};

const appendTrimmedFrame = (
  track: KeyframeTrackDescriptor,
  frame: Readonly<{ idx: number; startTime: number }>,
  acc: TrimmedTrackData,
): TrimmedTrackData => ({
  times: [...acc.times, (track.times[frame.idx] ?? ZERO) - frame.startTime],
  values: [...acc.values, ...readFrameNumbers(track, frame.idx)],
  stringValues: appendStringValue(track, frame.idx, acc.stringValues),
});

const trimTrack = (
  track: KeyframeTrackDescriptor,
  startTime: number,
  endTime: number,
): KeyframeTrackDescriptor => {
  let acc: TrimmedTrackData = { times: [], values: [], stringValues: [] };
  for (let idx = ZERO; idx < track.times.length; idx += ONE) {
    const stamp = track.times[idx] ?? ZERO;
    if (EffNumber.between(stamp, { minimum: startTime, maximum: endTime })) {
      acc = appendTrimmedFrame(track, { idx, startTime }, acc);
    }
  }
  return { ...track, times: acc.times, values: acc.values, stringValues: acc.stringValues };
};

export const trimClip = (
  clip: AnimationClipDescriptor,
  startTime: number,
  endTime: number,
): AnimationClipDescriptor => {
  const trimmed: KeyframeTrackDescriptor[] = [];
  for (const track of clip.tracks) {
    trimmed.push(trimTrack(track, startTime, endTime));
  }
  return { name: clip.name, duration: Math.max(ZERO, endTime - startTime), tracks: trimmed };
};

export const animationAction = (
  id: string,
  clip: AnimationClipDescriptor,
  options: Readonly<
    Partial<{
      time: number;
      timeScale: number;
      weight: number;
      loopMode: AnimationLoopMode;
      repetitions: number;
      clampWhenFinished: boolean;
      blendMode: AnimationBlendMode;
      enabled: boolean;
      paused: boolean;
    }>
  > = {},
): AnimationActionState => ({
  id,
  clip,
  time: options.time ?? ZERO,
  rawPhase: options.time ?? ZERO,
  loopCount: NEG_ONE,
  timeScale: options.timeScale ?? ONE,
  weight: EffNumber.clamp(options.weight ?? ONE, { minimum: ZERO, maximum: ONE }),
  loopMode: options.loopMode ?? "repeat",
  repetitions: Math.max(ZERO, Math.trunc(options.repetitions ?? Number.MAX_SAFE_INTEGER)),
  clampWhenFinished: options.clampWhenFinished ?? false,
  blendMode: options.blendMode ?? "normal",
  enabled: options.enabled ?? true,
  paused: options.paused ?? false,
  finished: false,
});

export const createAnimationMixer = (
  actions: readonly AnimationActionState[] = [],
  timeScale = ONE,
): AnimationMixerState => ({
  time: ZERO,
  timeScale,
  actions: [...actions],
});

const isOddPingPong = (loopMode: AnimationLoopMode, loopCount: number): boolean =>
  loopMode === "pingpong" && Math.abs(loopCount) % TWO === ONE;

const applyPingPongTime = (
  action: Readonly<{ loopMode: AnimationLoopMode; loopCount: number; duration: number }>,
  phase: number,
): number => {
  if (isOddPingPong(action.loopMode, action.loopCount)) {
    return action.duration - phase;
  }
  return phase;
};

const finishStoppedAction = (
  action: AnimationActionState,
  endPhase: number,
  nextLoopCount: number,
): AnimationActionState => {
  const sample = applyPingPongTime(
    { loopMode: action.loopMode, loopCount: nextLoopCount, duration: action.clip.duration },
    endPhase,
  );
  if (action.clampWhenFinished) {
    return {
      ...action,
      rawPhase: endPhase,
      time: sample,
      loopCount: nextLoopCount,
      paused: true,
      finished: true,
    };
  }
  return {
    ...action,
    rawPhase: endPhase,
    time: sample,
    loopCount: nextLoopCount,
    enabled: false,
    finished: true,
  };
};

const stepOnceAction = (action: AnimationActionState, deltaTime: number): AnimationActionState => {
  const { duration } = action.clip;
  let nextLoop = action.loopCount;
  if (nextLoop === NEG_ONE) {
    nextLoop = ZERO;
  }
  const nextPhase = action.rawPhase + deltaTime;
  if (nextPhase >= duration) {
    return finishStoppedAction(action, duration, nextLoop);
  }
  if (nextPhase < ZERO || (nextPhase === ZERO && deltaTime < ZERO)) {
    return finishStoppedAction(action, ZERO, nextLoop);
  }
  return { ...action, rawPhase: nextPhase, time: nextPhase, loopCount: nextLoop };
};

const initLoopCount = (loopCount: number, deltaTime: number): number => {
  if (loopCount === NEG_ONE && deltaTime >= ZERO) {
    return ZERO;
  }
  return loopCount;
};

const overflowEndPhase = (duration: number, deltaTime: number): number => {
  if (deltaTime > ZERO) {
    return duration;
  }
  return ZERO;
};

const wrapRepeatingOverflow = (
  action: AnimationActionState,
  step: Readonly<{ startLoops: number; raw: number; deltaTime: number }>,
): AnimationActionState => {
  const { duration } = action.clip;
  const loopDelta = Math.floor(step.raw / duration);
  const wrapped = step.raw - duration * loopDelta;
  const nextLoops = step.startLoops + Math.abs(loopDelta);
  if (action.repetitions - nextLoops <= ZERO) {
    return finishStoppedAction(action, overflowEndPhase(duration, step.deltaTime), nextLoops);
  }
  const meta = { loopMode: action.loopMode, loopCount: nextLoops, duration };
  return {
    ...action,
    rawPhase: wrapped,
    loopCount: nextLoops,
    time: applyPingPongTime(meta, wrapped),
  };
};

const stepRepeatingAction = (
  action: AnimationActionState,
  deltaTime: number,
): AnimationActionState => {
  const { duration } = action.clip;
  const startLoops = initLoopCount(action.loopCount, deltaTime);
  const raw = action.rawPhase + deltaTime;
  if (raw < duration && raw >= ZERO) {
    const meta = { loopMode: action.loopMode, loopCount: startLoops, duration };
    return { ...action, rawPhase: raw, loopCount: startLoops, time: applyPingPongTime(meta, raw) };
  }
  return wrapRepeatingOverflow(action, { startLoops, raw, deltaTime });
};

const stepZeroDelta = (action: AnimationActionState): AnimationActionState => {
  if (action.loopCount === NEG_ONE) {
    return action;
  }
  const meta = {
    loopMode: action.loopMode,
    loopCount: action.loopCount,
    duration: action.clip.duration,
  };
  return { ...action, time: applyPingPongTime(meta, action.rawPhase) };
};

const stepSingleAction = (
  action: AnimationActionState,
  scaledDelta: number,
): AnimationActionState => {
  if (!action.enabled || action.paused || action.finished) {
    return action;
  }
  const deltaTime = scaledDelta * action.timeScale;
  if (action.clip.duration <= ZERO) {
    return { ...action, rawPhase: ZERO, time: ZERO, finished: action.loopMode === "once" };
  }
  if (deltaTime === ZERO) {
    return stepZeroDelta(action);
  }
  if (action.loopMode === "once") {
    return stepOnceAction(action, deltaTime);
  }
  return stepRepeatingAction(action, deltaTime);
};

export const stepAnimationMixer = (
  mixer: AnimationMixerState,
  deltaSeconds: number,
): AnimationMixerState => {
  const scaledDelta = deltaSeconds * mixer.timeScale;
  const nextActions: AnimationActionState[] = [];
  for (const action of mixer.actions) {
    nextActions.push(stepSingleAction(action, scaledDelta));
  }
  return { ...mixer, time: mixer.time + scaledDelta, actions: nextActions };
};

export const evaluateClipAt = (
  clip: AnimationClipDescriptor,
  time: number,
): Readonly<Record<string, readonly number[]>> => {
  const result: Record<string, readonly number[]> = {};
  for (const track of clip.tracks) {
    if (track.kind !== "string") {
      result[track.name] = evaluateKeyframeTrackAt(track, time);
    }
  }
  return result;
};

export const crossFadeActions = (
  from: AnimationActionState,
  to: AnimationActionState,
  alpha: number,
): readonly [AnimationActionState, AnimationActionState] => {
  const clamped = EffNumber.clamp(alpha, { minimum: ZERO, maximum: ONE });
  return [
    { ...from, weight: ONE - clamped },
    { ...to, weight: clamped },
  ];
};

const blendMorphTarget = (
  buffers: Readonly<{ current: readonly number[]; base: Float32Array }>,
  target: Float32Array,
  weight: number,
): readonly number[] => {
  const out: number[] = [];
  for (let idx = ZERO; idx < buffers.current.length; idx += ONE) {
    const val = buffers.current[idx] ?? ZERO;
    out.push(val + ((target[idx] ?? ZERO) - (buffers.base[idx] ?? ZERO)) * weight);
  }
  return out;
};

export const evaluateMorphTargets = (
  basePositions: Float32Array,
  morphTargets: readonly Float32Array[],
  influences: readonly number[],
): Float32Array => {
  let acc: readonly number[] = [...basePositions];
  for (let targetIdx = ZERO; targetIdx < morphTargets.length; targetIdx += ONE) {
    const target = morphTargets[targetIdx];
    const weight = influences[targetIdx] ?? ZERO;
    if (Predicate.isNotUndefined(target) && weight !== ZERO) {
      acc = blendMorphTarget({ current: acc, base: basePositions }, target, weight);
    }
  }
  return new Float32Array(acc);
};
