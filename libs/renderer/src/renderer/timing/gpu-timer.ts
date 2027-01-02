import { Effect, Option, Schema } from "effect";

import type { GpuClock, GpuSpan } from "./gpu-clock.ts";

const taggedError = Schema.TaggedError;

export class GpuTimerMisuse extends taggedError<
  GpuTimerMisuse,
  { readonly brand: unique symbol }
>()("GpuTimerMisuse", {
  reason: Schema.Literals(["already-measuring", "not-measuring"]),
}) {}

/** @hime5 effect-three.renderer.timing.gpu-timer */
export interface GpuTimer {
  readonly begin: Effect.Effect<void, GpuTimerMisuse>;
  readonly end: Effect.Effect<Effect.Effect<Option.Option<GpuSpan>>, GpuTimerMisuse>;
}

type CloseMeasurement = ReturnType<GpuClock["open"]>;

const alwaysUntimed: CloseMeasurement = () => Effect.succeedNone;

export const createGpuTimer = ({
  gpuClock,
}: Readonly<{ gpuClock: Option.Option<GpuClock> }>): GpuTimer => {
  let measuring: Option.Option<CloseMeasurement> = Option.none();
  return {
    begin: Effect.suspend(() => {
      if (Option.isSome(measuring)) {
        return Effect.fail(GpuTimerMisuse.make({ reason: "already-measuring" }));
      }
      measuring = Option.some(
        gpuClock.pipe(
          Option.match({ onNone: () => alwaysUntimed, onSome: (clock) => clock.open() }),
        ),
      );
      return Effect.void;
    }),
    end: Effect.suspend(() => {
      if (Option.isNone(measuring)) {
        return Effect.fail(GpuTimerMisuse.make({ reason: "not-measuring" }));
      }
      const close = measuring.value;
      measuring = Option.none();
      return Effect.succeed(close());
    }),
  };
};
