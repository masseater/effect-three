import { ONE } from "@effect-three/core/numbers";
import { Array as EffArray, Effect } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { ALL_CASES } from "./all-cases.ts";
import { comparePixels } from "./pixels.ts";
import { renderAll } from "./scenes.ts";
import type { FramePair, PixelBackend } from "./scenes.ts";

/** @hime5 effect-three.test.pixel-match.limits */
const LIMITS = { largest: 1, leastLit: 2000, timeoutMs: 60_000, batchSize: 40 } as const;

/** @hime5 effect-three.test.pixel-match.backends */
const BACKENDS: readonly PixelBackend[] = ["webgl2", "webgpu"];

/** @hime5 effect-three.test.pixel-match.blank */
const BLANK: FramePair = { upstream: [], port: [] };

const findMismatches = (
  frames: ReadonlyMap<string, FramePair>,
  surfaces: typeof ALL_CASES,
): readonly string[] => {
  const mismatches: string[] = [];
  for (const { name, leastLit = LIMITS.leastLit } of surfaces) {
    const pair = frames.get(name) ?? BLANK;
    const { largest, litPixels } = comparePixels(pair.upstream, pair.port);
    if (largest > LIMITS.largest || litPixels < leastLit) {
      mismatches.push(`${name}: largest ${String(largest)}, lit ${String(litPixels)}`);
    }
  }
  return mismatches;
};

/** @hime5 effect-three.test.pixel-match.batch */
interface SceneBatch {
  readonly name: string;
  readonly backend: PixelBackend;
  readonly surfaces: typeof ALL_CASES;
}

/** @hime5 effect-three.test.pixel-match.batches */
const BATCHES: readonly SceneBatch[] = EffArray.flatMap((backend: PixelBackend) =>
  EffArray.map((surfaces: typeof ALL_CASES, index) => ({
    name: `${backend}, batch ${String(index + ONE)}`,
    backend,
    surfaces,
  }))(EffArray.chunksOf(ALL_CASES, LIMITS.batchSize)),
)(BACKENDS);

describe("materials and lights draw the pixels that three draws", () => {
  it.each(BATCHES)(
    "on $name",
    ({ backend, surfaces }) =>
      Effect.runPromise(
        renderAll(backend, surfaces).pipe(
          Effect.tap((frames) =>
            Effect.sync(() => {
              expect(frames.size).toBe(surfaces.length);
              expect(findMismatches(frames, surfaces)).toStrictEqual([]);
            }),
          ),
          Effect.asVoid,
        ),
      ),
    LIMITS.timeoutMs,
  );
});
