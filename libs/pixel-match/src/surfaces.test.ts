import { STEP } from "@effect-three/numbers";
import { comparePixels, renderAll, sceneBatches } from "@effect-three/pixel-scenes/comparison";
import { Array as EffArray, Effect } from "effect";
import { describe, expect, it } from "vite-plus/test";

type PixelBackend = Parameters<typeof renderAll>[0];

type Frames = Effect.Success<ReturnType<typeof renderAll>>;

type FramePair = NonNullable<ReturnType<Frames["get"]>>;

type Scenes = ReturnType<typeof sceneBatches>[number];

/** @hime5 effect-three.test.pixel-match.limits */
const LIMITS = { largest: 1, leastLit: 2000, timeoutMs: 60_000, batchSize: 40 } as const;

/** @hime5 effect-three.test.pixel-match.backends */
const BACKENDS: readonly PixelBackend[] = ["webgl2", "webgpu"];

/** @hime5 effect-three.test.pixel-match.blank */
const BLANK: FramePair = { upstream: [], port: [] };

const findMismatches = (frames: Frames, surfaces: Scenes): readonly string[] => {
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
  readonly surfaces: Scenes;
}

/** @hime5 effect-three.test.pixel-match.batches */
const BATCHES: readonly SceneBatch[] = EffArray.flatMap((backend: PixelBackend) =>
  EffArray.map((surfaces: Scenes, index) => ({
    name: `${backend}, batch ${String(index + STEP)}`,
    backend,
    surfaces,
  }))(sceneBatches(LIMITS.batchSize)),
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
