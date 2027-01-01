import { Effect } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { comparePixels } from "./pixels.ts";
import { renderAll } from "./scenes.ts";
import type { PixelBackend, FramePair } from "./scenes.ts";
import { SURFACE_CASES } from "./surface-cases.ts";

/** @hime5 effect-three.test.pixel-match.limits */
const LIMITS = { largest: 1, litPixels: 2000, timeoutMs: 60_000 } as const;

/** @hime5 effect-three.test.pixel-match.backends */
const BACKENDS: readonly PixelBackend[] = ["webgl2", "webgpu"];

const findMismatches = (frames: ReadonlyMap<string, FramePair>): readonly string[] => {
  const mismatches: string[] = [];
  for (const [name, pair] of frames) {
    const { largest, litPixels } = comparePixels(pair.upstream, pair.port);
    if (largest > LIMITS.largest || litPixels < LIMITS.litPixels) {
      mismatches.push(`${name}: largest ${String(largest)}, lit ${String(litPixels)}`);
    }
  }
  return mismatches;
};

describe("materials and lights draw the pixels that three draws", () => {
  it.each(BACKENDS)(
    "on %s",
    (backend) =>
      Effect.runPromise(
        renderAll(backend, SURFACE_CASES).pipe(
          Effect.tap((frames) =>
            Effect.sync(() => {
              expect(frames.size).toBe(SURFACE_CASES.length);
              expect(findMismatches(frames)).toStrictEqual([]);
            }),
          ),
          Effect.asVoid,
        ),
      ),
    LIMITS.timeoutMs,
  );
});
