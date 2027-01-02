import { createNodeMaterial } from "@effect-three/shading/materials";
import { tslTexture3D, tslUv, tslVec3, tslVec4 } from "@effect-three/tsl/tsl";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as EffArray, Effect, Equal, Layer } from "effect";
import { constant, integer, record } from "fast-check";

import {
  GpuRenderer,
  createRenderTarget,
  headlessBackendLive,
  sliceRenderTarget,
} from "./index.ts";

/** @hime5 effect-three.test.target-slices.plan */
const PLAN = {
  runs: 100,
  side: 8,
  shades: 8,
  blue: 0.25,
  opaque: 1,
  middle: 0.5,
  deepest: 6,
} as const;

/** @hime5 effect-three.test.target-slices.first-seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.target-slices.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.target-slices.frame */
const FRAME = { width: PLAN.side, height: PLAN.side } as const;

/** @hime5 effect-three.test.target-slices.case */
interface SliceCase {
  readonly depth: number;
  readonly layer: number;
}

const shadeMaterial = (layer: number): ReturnType<typeof createNodeMaterial> =>
  createNodeMaterial({
    id: `slice-shade-${String(layer)}`,
    toneMapped: false,
    outputNode: tslVec4(tslUv().x, layer / PLAN.shades, PLAN.blue, PLAN.opaque),
  });

const pictureMaterial = (
  volume: ReturnType<typeof createRenderTarget>,
  along: number,
): ReturnType<typeof createNodeMaterial> => {
  const place = tslVec3(tslUv(), along);
  return createNodeMaterial({
    id: `slice-picture-${String(along)}`,
    toneMapped: false,
    outputNode: tslTexture3D(volume.texture, place),
  });
};

const fillLayers = Effect.fn(function* fillLayers(
  volume: ReturnType<typeof createRenderTarget>,
  depth: number,
) {
  const renderer = yield* GpuRenderer;
  const layers = EffArray.makeBy(depth, (layer) => ({
    target: sliceRenderTarget(volume, { layer }),
    material: shadeMaterial(layer),
  }));
  yield* Effect.forEach(
    layers,
    ({ target, material }) => renderer.renderFullscreenQuad(target, material),
    { concurrency: 1, discard: true },
  );
});

const keepsLayers = Effect.fn(function* keepsLayers({ depth, layer }: SliceCase) {
  const renderer = yield* GpuRenderer;
  const volume = createRenderTarget({ ...FRAME, shape: "volume", depth });
  const flat = createRenderTarget(FRAME);
  const shown = createRenderTarget(FRAME);
  yield* fillLayers(volume, depth);
  yield* renderer.renderFullscreenQuad(flat, shadeMaterial(layer));
  yield* renderer.renderFullscreenQuad(
    shown,
    pictureMaterial(volume, (layer + PLAN.middle) / depth),
  );
  const [wanted, drawn, sampled] = yield* Effect.forEach(
    [flat, sliceRenderTarget(volume, { layer }), shown] as const,
    (target) => renderer.readRenderTargetPixels(target),
    { concurrency: 1 },
  );
  return Equal.equals(drawn, wanted) && Equal.equals(sampled, wanted);
});

const runHeadless = (plan: SliceCase): Effect.Effect<boolean> =>
  headlessBackendLive(FRAME).pipe(
    Layer.build,
    Effect.flatMap((context) => keepsLayers(plan).pipe(Effect.provideContext(context))),
    Effect.orDie,
    Effect.scoped,
  );

oracleProperty({
  id: "effect-three.renderer.headless-target-slices",
  owns: [
    "src/renderer/targets/target-slices.ts#sliceRenderTarget",
    "src/renderer/targets/cpu-buffers.ts#sliceCpuBuffers",
  ],
  law: {
    statement: "Each slice of a volume target keeps the picture that was drawn into it.",
    authority: "three@0.188.0 Renderer.setRenderTarget with an active layer",
    limits: "Level zero of a color volume on the headless backend.",
  },
  histories: {
    arbitrary: integer({ min: 2, max: PLAN.deepest }).chain((depth) =>
      record({ depth: constant(depth), layer: integer({ min: 0, max: depth - FIRST_SEED }) }),
    ),
    runs: PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (plan, observe) =>
    Effect.runPromise(
      runHeadless(plan).pipe(
        Effect.tap((isKept) =>
          Effect.sync(() => {
            observe("kept slices", isKept);
          }),
        ),
        Effect.asVoid,
      ),
    ),
  check: (_plan, observations, expected) => {
    for (const { checkpoint, value } of observations) {
      if (value !== expected) {
        return differs(checkpoint, "slice pixels", value, expected) ?? pass;
      }
    }
    return pass;
  },
});
