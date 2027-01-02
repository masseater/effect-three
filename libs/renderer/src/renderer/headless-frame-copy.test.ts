import { createNodeMaterial } from "@effect-three/shading/materials";
import { createFramebufferTexture } from "@effect-three/shading/textures";
import { tslTexture, tslUv, tslVec4 } from "@effect-three/tsl/tsl";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Effect, Equal, Layer } from "effect";
import { integer, record } from "fast-check";

import { GpuRenderer, createRenderTarget, headlessBackendLive } from "./index.ts";

/** @hime5 effect-three.test.frame-copy.plan */
const PLAN = { runs: 100, side: 16, start: 7, cut: 9, blue: 0.5, opaque: 1 } as const;

/** @hime5 effect-three.test.frame-copy.first-seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.frame-copy.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.frame-copy.frame */
const FRAME = { width: PLAN.side, height: PLAN.side } as const;

/** @hime5 effect-three.test.frame-copy.case */
interface CopyCase {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const gradientMaterial = (): ReturnType<typeof createNodeMaterial> =>
  createNodeMaterial({
    id: "frame-copy-gradient",
    toneMapped: false,
    outputNode: tslVec4(tslUv(), PLAN.blue, PLAN.opaque),
  });

const pictureMaterial = (
  copied: ReturnType<typeof createFramebufferTexture>,
): ReturnType<typeof createNodeMaterial> =>
  createNodeMaterial({
    id: "frame-copy-picture",
    toneMapped: false,
    outputNode: tslTexture(copied, tslUv()),
  });

const copiesRegion = Effect.fn(function* copiesRegion(region: CopyCase) {
  const renderer = yield* GpuRenderer;
  const source = createRenderTarget(FRAME);
  const shown = createRenderTarget(region);
  const copied = createFramebufferTexture(region);
  yield* renderer.renderFullscreenQuad(source, gradientMaterial());
  yield* renderer
    .setRenderTarget(source)
    .pipe(Effect.andThen(renderer.copyFramebufferToTexture(copied, region)));
  yield* renderer.renderFullscreenQuad(shown, pictureMaterial(copied));
  const reads = [
    renderer.readRenderTargetPixels(shown),
    renderer.readRenderTargetPixels(source, region),
  ] as const;
  const [drawn, wanted] = yield* Effect.all(reads, { concurrency: 1 });
  return Equal.equals([...drawn], [...wanted]);
});

const runHeadless = (region: CopyCase): Effect.Effect<boolean> =>
  headlessBackendLive(FRAME).pipe(
    Layer.build,
    Effect.flatMap((context) => copiesRegion(region).pipe(Effect.provideContext(context))),
    Effect.orDie,
    Effect.scoped,
  );

oracleProperty({
  id: "effect-three.renderer.headless-frame-copy",
  owns: ["src/renderer/headless/frame-cut.ts#cutFrame"],
  law: {
    statement: "A copied frame holds the pixels of the region that was copied.",
    authority: "three@0.188.0 Renderer.copyFramebufferToTexture",
    limits: "The region lies inside the frame and the color is copied.",
  },
  histories: {
    arbitrary: record({
      x: integer({ min: 0, max: PLAN.start }),
      y: integer({ min: 0, max: PLAN.start }),
      width: integer({ min: 1, max: PLAN.cut }),
      height: integer({ min: 1, max: PLAN.cut }),
    }),
    runs: PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (plan, observe) =>
    Effect.runPromise(
      runHeadless(plan).pipe(
        Effect.tap((isSame) =>
          Effect.sync(() => {
            observe("copied region", isSame);
          }),
        ),
        Effect.asVoid,
      ),
    ),
  check: (_plan, observations, expected) => {
    for (const { checkpoint, value } of observations) {
      if (value !== expected) {
        return differs(checkpoint, "region pixels", value, expected) ?? pass;
      }
    }
    return pass;
  },
});
