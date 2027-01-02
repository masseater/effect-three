import { NEG_ONE, ONE, TWO, ZERO } from "@effect-three/core/numbers";

import type { ActionSettings } from "./action-types.ts";
import type { TrackEndings } from "./tracks.ts";

/** @hime5 effect-three.runtime.loop.state */
export interface LoopState {
  readonly time: number;
  readonly loopCount: number;
  readonly endings: TrackEndings;
  readonly clipTime: number;
  readonly loopDelta: number;
  readonly isLooped: boolean;
  readonly isFinished: boolean;
  readonly direction: number;
}

/** @hime5 effect-three.runtime.loop.step */
interface LoopStep {
  readonly settings: ActionSettings;
  readonly duration: number;
  readonly deltaTime: number;
  readonly loopCount: number;
  readonly endings: TrackEndings;
}

const isMirrored = ({ settings }: LoopStep, loopCount: number): boolean =>
  settings.loopMode === "pingpong" && Math.abs(loopCount) % TWO === ONE;

const mirror = (step: LoopStep, loopCount: number, time: number): number => {
  if (isMirrored(step, loopCount)) {
    return step.duration - time;
  }
  return time;
};

const endingFor = (isEdge: boolean, isFlat: boolean): NonNullable<TrackEndings["endingStart"]> => {
  if (!isEdge) {
    return "wrap-around";
  }
  if (isFlat) {
    return "zero-slope";
  }
  return "zero-curvature";
};

const endingsAt = (
  { settings }: LoopStep,
  edges: Readonly<{ atStart: boolean; atEnd: boolean }>,
): TrackEndings => {
  if (settings.loopMode === "pingpong") {
    return { endingStart: "zero-slope", endingEnd: "zero-slope" };
  }
  return {
    endingStart: endingFor(edges.atStart, settings.zeroSlopeAtStart),
    endingEnd: endingFor(edges.atEnd, settings.zeroSlopeAtEnd),
  };
};

const settle = (step: LoopStep, change: Readonly<Partial<LoopState>>): LoopState => {
  const state = {
    time: step.settings.time,
    loopCount: step.loopCount,
    endings: step.endings,
    loopDelta: ZERO,
    isLooped: false,
    isFinished: false,
    direction: ZERO,
    ...change,
  };
  return { clipTime: state.time, ...state };
};

const stepStill = (step: LoopStep): LoopState => {
  const { time } = step.settings;
  if (step.loopCount === NEG_ONE) {
    return settle(step, {});
  }
  return settle(step, { clipTime: mirror(step, step.loopCount, time) });
};

const directionOf = (deltaTime: number): number => {
  if (deltaTime < ZERO) {
    return NEG_ONE;
  }
  return ONE;
};

const onceEndings = (step: LoopStep): TrackEndings => {
  if (step.loopCount === NEG_ONE) {
    return endingsAt(step, { atStart: true, atEnd: true });
  }
  return step.endings;
};

const isOutside = (time: number, duration: number): boolean => time >= duration || time < ZERO;

const stepOnce = (step: LoopStep): LoopState => {
  const { settings, duration, deltaTime } = step;
  const time = settings.time + deltaTime;
  const endings = onceEndings(step);
  const loopCount = Math.max(step.loopCount, ZERO);
  if (isOutside(time, duration)) {
    return settle(step, {
      time: duration * Number(time >= duration),
      endings,
      loopCount,
      isFinished: true,
      direction: directionOf(deltaTime),
    });
  }
  return settle(step, { time, endings, loopCount });
};

const enterLoops = (step: LoopStep): LoopStep => {
  if (step.loopCount !== NEG_ONE) {
    return step;
  }
  const isSingle = step.settings.repetitions === ZERO;
  if (step.deltaTime >= ZERO) {
    return {
      ...step,
      loopCount: ZERO,
      endings: endingsAt(step, { atStart: true, atEnd: isSingle }),
    };
  }
  return { ...step, endings: endingsAt(step, { atStart: isSingle, atEnd: true }) };
};

const finishLoops = (step: LoopStep, counted: number): LoopState => {
  const time = step.duration * Number(step.deltaTime > ZERO);
  return settle(step, {
    time,
    clipTime: mirror(step, counted, time),
    isFinished: true,
    direction: directionOf(step.deltaTime),
  });
};

const wrapLoops = (step: LoopStep, time: number): LoopState => {
  const loopDelta = Math.floor(time / step.duration);
  const wrapped = time - step.duration * loopDelta;
  const loopCount = step.loopCount + Math.abs(loopDelta);
  const pending = step.settings.repetitions - loopCount;
  if (pending <= ZERO) {
    return finishLoops(step, loopCount);
  }
  const isLast = pending === ONE;
  const isBackward = step.deltaTime < ZERO;
  return settle(step, {
    time: wrapped,
    clipTime: mirror(step, loopCount, wrapped),
    loopCount,
    loopDelta,
    isLooped: true,
    endings: endingsAt(step, { atStart: isLast && isBackward, atEnd: isLast && !isBackward }),
  });
};

const stepRepeated = (step: LoopStep): LoopState => {
  const entered = enterLoops(step);
  const time = step.settings.time + step.deltaTime;
  if (!isOutside(time, step.duration)) {
    return settle(entered, { time, clipTime: mirror(entered, entered.loopCount, time) });
  }
  const wrapped = wrapLoops(entered, time);
  if (wrapped.isFinished) {
    return { ...wrapped, loopCount: step.loopCount };
  }
  return wrapped;
};

export const advanceLoop = (step: LoopStep): LoopState => {
  if (step.deltaTime === ZERO) {
    return stepStill(step);
  }
  if (step.settings.loopMode === "once") {
    return stepOnce(step);
  }
  return stepRepeated(step);
};
