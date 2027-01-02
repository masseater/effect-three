import { recordBoth, soundScripts } from "@effect-three/pixel-scenes/sounds";
import { Array as EffArray, Effect, pipe } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

/** @hime5 effect-three.test.sound-match.limits */
const LIMITS = { difference: 1e-6, leastLoud: 0.05 } as const;

const loudest = (samples: Float32Array): number => {
  let peak = 0;
  for (const sample of samples) {
    peak = Math.max(peak, Math.abs(sample));
  }
  return peak;
};

const widestGap = (left: Float32Array, right: Float32Array): number => {
  let widest = 0;
  for (const [index, sample] of left.entries()) {
    widest = Math.max(widest, Math.abs(sample - (right[index] ?? Number.NaN)));
  }
  return widest;
};

describe("sounds play the samples that three plays", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["performance"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(soundScripts())("$name", (script) =>
    Effect.runPromise(
      Effect.gen(function* compare() {
        const { upstream, port } = yield* recordBoth({
          script,
          advance: (milliseconds) => {
            vi.advanceTimersByTime(milliseconds);
          },
        });
        const gaps = EffArray.zipWith(upstream.samples, port.samples, widestGap);
        const isAlike = pipe(
          gaps,
          EffArray.every((gap) => gap <= LIMITS.difference),
        );
        const isHeard = pipe(
          upstream.samples,
          EffArray.every((samples) => loudest(samples) > LIMITS.leastLoud),
        );

        expect(port.states).toStrictEqual(upstream.states);
        expect(isAlike).toBe(true);
        expect(isHeard).toBe(true);
      }),
    ),
  );
});
