import { basicMaterial } from "@effect-three/shading/materials";
import { orthographicCamera } from "@effect-three/spatial/cameras";
import { planeGeometry } from "@effect-three/spatial/geometry";
import { createClippingGroup, createMesh, createSceneHandle } from "@effect-three/spatial/scene";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as EffArray, Effect, Layer } from "effect";
import { boolean, integer, record } from "fast-check";

import { GpuRenderer, createRenderTarget, headlessBackendLive } from "./index.ts";

/** @hime5 effect-three.test.headless-clipping.plan */
const PLAN = {
  runs: 100,
  side: 8,
  reach: 4,
  center: 0.5,
  channels: 4,
  lit: 255,
  near: 0.1,
  far: 10,
  away: 3,
} as const;

/** @hime5 effect-three.test.headless-clipping.fixed-seed */
const FIXED_SEED = 1;

/** @hime5 effect-three.test.headless-clipping.seeds */
const FIXED_SEEDS = [FIXED_SEED];

/** @hime5 effect-three.test.headless-clipping.frame */
const FRAME = { width: PLAN.side, height: PLAN.side } as const;

/** @hime5 effect-three.test.headless-clipping.case */
interface ClipCase {
  readonly across: number;
  readonly up: number;
  readonly clipIntersection: boolean;
}

/** @hime5 effect-three.test.headless-clipping.cut-range */
const CUT_RANGE = integer({ min: -PLAN.reach, max: PLAN.reach });

const shownCells = ({ across, up, clipIntersection }: ClipCase): string =>
  EffArray.join(
    EffArray.makeBy(PLAN.side * PLAN.side, (cell) => {
      const isRight = (cell % PLAN.side) - PLAN.reach + PLAN.center > across;
      const isAbove = PLAN.reach - Math.floor(cell / PLAN.side) - PLAN.center > up;
      if ((isRight && isAbove) || (clipIntersection && (isRight || isAbove))) {
        return "#";
      }
      return ".";
    }),
    "",
  );

const cutScene = ({
  across,
  up,
  clipIntersection,
}: ClipCase): ReturnType<typeof createSceneHandle> => {
  const group = createClippingGroup({
    clippingPlanes: [
      { normal: { x: 1, y: 0, zz: 0 }, constant: -across },
      { normal: { x: 0, y: 1, zz: 0 }, constant: -up },
    ],
    clipIntersection,
  });
  group.add(createMesh(planeGeometry(FRAME), basicMaterial({ id: "sheet" })));
  const scene = createSceneHandle();
  scene.add(group);
  return scene;
};

const drawCut = Effect.fn(function* drawCut(plan: ClipCase) {
  const renderer = yield* GpuRenderer;
  const target = createRenderTarget(FRAME);
  yield* renderer.setRenderTarget(target);
  yield* renderer.renderScene({
    scene: cutScene(plan),
    camera: orthographicCamera({
      left: -PLAN.reach,
      right: PLAN.reach,
      top: PLAN.reach,
      bottom: -PLAN.reach,
      near: PLAN.near,
      far: PLAN.far,
      position: { x: 0, y: 0, zz: PLAN.away },
    }),
    materials: {},
  });
  const pixels = yield* renderer.readRenderTargetPixels(target);
  return EffArray.join(
    EffArray.makeBy(PLAN.side * PLAN.side, (cell) => {
      if (pixels[cell * PLAN.channels] === PLAN.lit) {
        return "#";
      }
      return ".";
    }),
    "",
  );
});

const runHeadless = (plan: ClipCase): Effect.Effect<string> =>
  headlessBackendLive(FRAME).pipe(
    Layer.build,
    Effect.flatMap((context) => drawCut(plan).pipe(Effect.provideContext(context))),
    Effect.orDie,
    Effect.scoped,
  );

oracleProperty({
  id: "effect-three.renderer.headless-clipping",
  owns: ["src/renderer/scene-collect/uncut-point.ts#isUncut"],
  law: {
    statement:
      "A clipping group shows a point that lies in front of every plane, or of any plane when it clips the intersection.",
    authority: "three@0.188.0 ClippingGroup and ClippingNode",
    limits: "Two axis-aligned planes over one sheet on the headless backend.",
  },
  histories: {
    arbitrary: record({ across: CUT_RANGE, up: CUT_RANGE, clipIntersection: boolean() }),
    runs: PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: shownCells,
  driver: (plan, observe) =>
    Effect.runPromise(
      runHeadless(plan).pipe(
        Effect.tap((seen) =>
          Effect.sync(() => {
            observe("cells", seen);
          }),
        ),
        Effect.asVoid,
      ),
    ),
  check: (_plan, observations, expected) => {
    for (const { checkpoint, value } of observations) {
      if (value !== expected) {
        return differs(checkpoint, "shown cells", value, expected) ?? pass;
      }
    }
    return pass;
  },
});
