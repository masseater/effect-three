import { Array as EffArray, Effect } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { COLOR_CASES } from "./color-cases.ts";
import { MATH_CASES } from "./math-cases.ts";
import { nodeSurface } from "./node-case.ts";
import { comparePixels } from "./pixels.ts";
import { renderAll } from "./scenes.ts";
import type { FramePair, PixelBackend, SurfaceCase } from "./scenes.ts";
import { SLOT_CASES } from "./slot-cases.ts";
import { SURFACE_CASES } from "./surface-cases.ts";
import { TARGET_CASES } from "./target-cases.ts";

/** @hime5 effect-three.test.pixel-match.limits */
const LIMITS = { largest: 1, litPixels: 2000, timeoutMs: 60_000 } as const;

/** @hime5 effect-three.test.pixel-match.backends */
const BACKENDS: readonly PixelBackend[] = ["webgl2", "webgpu"];

/** @hime5 effect-three.test.pixel-match.all-cases */
const ALL_CASES: readonly SurfaceCase[] = [
  ...SURFACE_CASES,
  ...EffArray.map(nodeSurface)(MATH_CASES),
  ...EffArray.map(nodeSurface)(COLOR_CASES),
  ...SLOT_CASES,
  ...TARGET_CASES,
];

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
        renderAll(backend, ALL_CASES).pipe(
          Effect.tap((frames) =>
            Effect.sync(() => {
              expect(frames.size).toBe(ALL_CASES.length);
              expect(findMismatches(frames)).toStrictEqual([]);
            }),
          ),
          Effect.asVoid,
        ),
      ),
    LIMITS.timeoutMs,
  );
});
