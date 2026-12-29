import { ONE, ZERO } from "@effect-three/core/numbers";
import { Effect, Number as EffNumber, Ref } from "effect";

import type { ClockMode } from "#/types.ts";

/** @hime5 effect-three.renderer.clock.default-fixed-dt */
const DEFAULT_FIXED_DT = 0.016666666666666666;

/** @hime5 effect-three.renderer.clock.default-max-delta */
const DEFAULT_MAX_DELTA = 0.25;

/** @hime5 effect-three.renderer.clock.default-max-steps */
const DEFAULT_MAX_STEPS = 8;

/** @hime5 effect-three.renderer.clock.state */
export interface FrameClockState {
  readonly mode: ClockMode;
  readonly fixedStep: number;
  readonly maxDelta: number;
  readonly maxSteps: number;
  readonly elapsed: number;
  readonly accumulator: number;
  readonly frame: number;
}

/** @hime5 effect-three.renderer.clock.tick-result */
export interface FrameTickResult {
  readonly state: FrameClockState;
  readonly steps: number;
  readonly delta: number;
}

/** @hime5 effect-three.renderer.clock.handle */
export interface FrameClockHandle {
  readonly tick: (rawDelta: number) => Effect.Effect<FrameTickResult>;
  readonly getState: Effect.Effect<FrameClockState>;
  readonly reset: Effect.Effect<FrameClockState>;
}

const finitePositive = (val: number, fallback: number): number => {
  if (!Number.isFinite(val) || val <= ZERO) {
    return fallback;
  }
  return Math.max(Number.EPSILON, val);
};

export const createClockState = (
  options: Readonly<
    Partial<{ mode: ClockMode; fixedStep: number; maxDelta: number; maxSteps: number }>
  > = {},
): FrameClockState => ({
  mode: options.mode ?? "fixed-step",
  fixedStep: finitePositive(options.fixedStep ?? DEFAULT_FIXED_DT, DEFAULT_FIXED_DT),
  maxDelta: finitePositive(options.maxDelta ?? DEFAULT_MAX_DELTA, DEFAULT_MAX_DELTA),
  maxSteps: Math.max(ONE, Math.trunc(options.maxSteps ?? DEFAULT_MAX_STEPS)),
  elapsed: ZERO,
  accumulator: ZERO,
  frame: ZERO,
});

const advanceFixedStep = (state: FrameClockState, clampedDelta: number): FrameTickResult => {
  const total = state.accumulator + clampedDelta;
  const steps = Math.min(state.maxSteps, Math.floor(total / state.fixedStep));
  const consumed = steps * state.fixedStep;
  return {
    state: {
      ...state,
      elapsed: state.elapsed + consumed,
      accumulator: Math.max(ZERO, total - consumed),
      frame: state.frame + steps,
    },
    steps,
    delta: consumed,
  };
};

export const advanceClock = (state: FrameClockState, rawDelta: number): FrameTickResult => {
  const clamped = EffNumber.clamp(rawDelta, { minimum: ZERO, maximum: state.maxDelta });
  if (state.mode === "fixed-step") {
    return advanceFixedStep(state, clamped);
  }
  return {
    state: {
      ...state,
      elapsed: state.elapsed + clamped,
      accumulator: ZERO,
      frame: state.frame + ONE,
    },
    steps: ONE,
    delta: clamped,
  };
};

export const createFrameClock = (
  options: Readonly<
    Partial<{ mode: ClockMode; fixedStep: number; maxDelta: number; maxSteps: number }>
  > = {},
): Effect.Effect<FrameClockHandle> =>
  Effect.gen(function* makeClock() {
    const initial = createClockState(options);
    const ref = yield* Ref.make(initial);
    return {
      tick: (rawDelta: number): Effect.Effect<FrameTickResult> =>
        Ref.modify(ref, (current) => {
          const next = advanceClock(current, rawDelta);
          return [next, next.state];
        }),
      getState: Ref.get(ref),
      reset: Ref.set(ref, initial).pipe(Effect.as(initial)),
    };
  });
