import type { Effect, Option } from "effect";

/** @hime5 effect-three.renderer.timing.gpu-span */
export interface GpuSpan {
  readonly start: Option.Option<number>;
  readonly end: Option.Option<number>;
  readonly delta: number;
}

/** @hime5 effect-three.renderer.timing.gpu-clock */
export interface GpuClock {
  readonly isRunning: () => boolean;
  readonly open: () => () => Effect.Effect<Option.Option<GpuSpan>>;
}

/** @hime5 effect-three.renderer.timing.nanos-per-milli */
export const NANOS_PER_MILLI = 1_000_000;
