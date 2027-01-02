import { createNodeMaterial } from "@effect-three/shading/materials";
import { createCubeRenderTarget } from "@effect-three/shading/textures";
import { tslUv, tslVec4 } from "@effect-three/tsl/tsl";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as EffArray, Effect, Equal, Layer, pipe } from "effect";
import { boolean, integer, record } from "fast-check";

import {
  GpuRenderer,
  createRenderTarget,
  headlessBackendLive,
  sliceRenderTarget,
} from "./index.ts";

/** @hime5 effect-three.test.headless-clear.plan */
const PLAN = { runs: 100, side: 4, shades: 255, blue: 0.25, opaque: 1, faces: 6 } as const;

/** @hime5 effect-three.test.headless-clear.first-seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.headless-clear.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.headless-clear.frame */
const FRAME = { width: PLAN.side, height: PLAN.side } as const;

/** @hime5 effect-three.test.headless-clear.case */
interface ClearCase {
  readonly red: number;
  readonly green: number;
  readonly color: boolean;
}

const washMaterial = (): ReturnType<typeof createNodeMaterial> =>
  createNodeMaterial({
    id: "clear-wash",
    toneMapped: false,
    outputNode: tslVec4(tslUv(), PLAN.blue, PLAN.opaque),
  });

const readAll = Effect.fn(function* readAll(
  targets: readonly ReturnType<typeof createRenderTarget>[],
) {
  const renderer = yield* GpuRenderer;
  return yield* Effect.forEach(targets, (target) => renderer.readRenderTargetPixels(target), {
    concurrency: 1,
  });
});

const evenly = ({ red, green }: ClearCase): Uint8Array =>
  new Uint8Array(
    EffArray.flatten(
      EffArray.makeBy(PLAN.side * PLAN.side, () => [red, green, PLAN.shades, PLAN.shades]),
    ),
  );

/** @hime5 effect-three.test.headless-clear.targets */
interface WashedTargets {
  readonly flat: ReturnType<typeof createRenderTarget>;
  readonly cube: ReturnType<typeof createCubeRenderTarget>;
  readonly all: readonly ReturnType<typeof createRenderTarget>[];
}

const washTargets = Effect.fn(function* washTargets(): Effect.fn.Return<
  WashedTargets,
  never,
  GpuRenderer
> {
  const renderer = yield* GpuRenderer;
  const flat = createRenderTarget(FRAME);
  const cube = createCubeRenderTarget({ size: PLAN.side, mipmaps: false });
  const faces = EffArray.makeBy(PLAN.faces, (layer) => sliceRenderTarget(cube, { layer }));
  const all = [flat, ...faces];
  const wash = washMaterial();
  yield* Effect.forEach(all, (target) => renderer.renderFullscreenQuad(target, wash), {
    concurrency: 1,
    discard: true,
  });
  return { flat, cube, all };
});

const clearTargets = Effect.fn(function* clearTargets(
  { flat, cube }: WashedTargets,
  { red, green, color }: ClearCase,
) {
  const renderer = yield* GpuRenderer;
  const tint = { red: red / PLAN.shades, green: green / PLAN.shades, blue: PLAN.opaque };
  yield* renderer.setClearColor(tint);
  yield* renderer.setRenderTarget(flat);
  yield* renderer.setViewport({ x: 0, y: 0, width: 1, height: 1 });
  yield* renderer.clear({ color });
  yield* renderer.clearCubeTarget(cube, { color });
});

const clearsAsAsked = Effect.fn(function* clearsAsAsked(plan: ClearCase) {
  const targets = yield* washTargets();
  const drawn = yield* readAll(targets.all);
  yield* clearTargets(targets, plan);
  const left = yield* readAll(targets.all);
  if (!plan.color) {
    return Equal.equals(left, drawn);
  }
  const wanted = evenly(plan);
  return pipe(
    left,
    EffArray.every((pixels) => Equal.equals(pixels, wanted)),
  );
});

const runHeadless = (plan: ClearCase): Effect.Effect<boolean> =>
  headlessBackendLive(FRAME).pipe(
    Layer.build,
    Effect.flatMap((context) => clearsAsAsked(plan).pipe(Effect.provideContext(context))),
    Effect.orDie,
    Effect.scoped,
  );

oracleProperty({
  id: "effect-three.renderer.headless-clear",
  owns: [
    "src/renderer/clear-controls.ts#makeClearControls",
    "src/renderer/frame-state/surface-opening.ts#createClearing",
    "src/renderer/targets/cpu-buffers.ts#clearCpuBuffers",
  ],
  law: {
    statement:
      "Clearing fills every pixel with the clear color, or keeps the picture when color is left out.",
    authority: "three@0.188.0 Renderer.clear and CubeRenderTarget.clear",
    limits: "Color of a flat target and of the six cube faces on the headless backend.",
  },
  histories: {
    arbitrary: record({
      red: integer({ min: 0, max: PLAN.shades }),
      green: integer({ min: 0, max: PLAN.shades }),
      color: boolean(),
    }),
    runs: PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (plan, observe) =>
    Effect.runPromise(
      runHeadless(plan).pipe(
        Effect.tap((isRight) =>
          Effect.sync(() => {
            observe("cleared targets", isRight);
          }),
        ),
        Effect.asVoid,
      ),
    ),
  check: (_plan, observations, expected) => {
    for (const { checkpoint, value } of observations) {
      if (value !== expected) {
        return differs(checkpoint, "cleared pixels", value, expected) ?? pass;
      }
    }
    return pass;
  },
});
