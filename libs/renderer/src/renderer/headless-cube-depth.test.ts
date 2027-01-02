import { createNodeMaterial } from "@effect-three/shading/materials";
import { createCubeDepthTexture, createCubeRenderTarget } from "@effect-three/shading/textures";
import { tslCubeTexture, tslVec3, tslVec4 } from "@effect-three/tsl/tsl";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as EffArray, Effect, Layer, Option } from "effect";
import { integer, tuple } from "fast-check";

import {
  GpuRenderer,
  createRenderTarget,
  headlessBackendLive,
  sliceRenderTarget,
} from "./index.ts";

/** @hime5 effect-three.test.cube-depth.plan */
const PLAN = { runs: 100, side: 4, white: 255, opaque: 1, margin: 2, red: 0 } as const;

/** @hime5 effect-three.test.cube-depth.fixed-seed */
const FIXED_SEED = 1;

/** @hime5 effect-three.test.cube-depth.seeds */
const FIXED_SEEDS = [FIXED_SEED];

/** @hime5 effect-three.test.cube-depth.frame */
const FRAME = { width: PLAN.side, height: PLAN.side } as const;

/** @hime5 effect-three.test.cube-depth.face-directions */
const FACE_DIRECTIONS = [
  { x: 1, y: 0, zz: 0 },
  { x: -1, y: 0, zz: 0 },
  { x: 0, y: 1, zz: 0 },
  { x: 0, y: -1, zz: 0 },
  { x: 0, y: 0, zz: 1 },
  { x: 0, y: 0, zz: -1 },
] as const;

/** @hime5 renderer.renderer.headless-cube-depth-test.face-shades */
type FaceShades = readonly [number, number, number, number, number, number];

/** @hime5 renderer.renderer.headless-cube-depth-test.shade-arbitrary */
const shadeArbitrary = integer({ min: PLAN.margin, max: PLAN.white - PLAN.margin });

const readFaces = Effect.fn(function* readFaces(shades: FaceShades) {
  const renderer = yield* GpuRenderer;
  const cube = createCubeRenderTarget({ size: PLAN.side, mipmaps: false });
  const depth = createCubeDepthTexture({ size: PLAN.side });
  cube.depthTexture = Option.some(depth);
  for (const [layer, shade] of shades.entries()) {
    yield* renderer.setRenderTarget(sliceRenderTarget(cube, { layer }));
    yield* renderer.setClearDepth(shade / PLAN.white);
    yield* renderer.clear();
  }
  const shown = createRenderTarget(FRAME);
  return yield* Effect.forEach(
    FACE_DIRECTIONS,
    ({ x, y, zz }, face) => {
      const read = tslCubeTexture(depth, tslVec3(x, y, zz)).x;
      const material = createNodeMaterial({
        id: `face ${String(face)}`,
        toneMapped: false,
        outputNode: tslVec4(read, read, read, PLAN.opaque),
      });
      return renderer.renderFullscreenQuad(shown, material).pipe(
        Effect.andThen(renderer.readRenderTargetPixels(shown)),
        Effect.map((pixels) => pixels[PLAN.red] ?? PLAN.white),
      );
    },
    { concurrency: 1 },
  );
});

const runHeadless = (shades: FaceShades): Effect.Effect<readonly number[]> =>
  headlessBackendLive(FRAME).pipe(
    Layer.build,
    Effect.flatMap((context) => readFaces(shades).pipe(Effect.provideContext(context))),
    Effect.orDie,
    Effect.scoped,
  );

oracleProperty({
  id: "effect-three.renderer.headless-cube-depth",
  owns: [
    "src/renderer/headless/frame-cut.ts#withCubeDepthFace",
    "src/renderer/targets/target-slices.ts#faceDepth",
  ],
  law: {
    statement: "A cube depth texture returns, along each axis, the depth stored for that face.",
    authority: "three@0.188.0 CubeDepthTexture as CubeRenderTarget.depthTexture",
    limits: "Uniform depth on each face, level zero, on the headless backend.",
  },
  histories: {
    arbitrary: tuple(
      shadeArbitrary,
      shadeArbitrary,
      shadeArbitrary,
      shadeArbitrary,
      shadeArbitrary,
      shadeArbitrary,
    ),
    runs: PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (shades) => EffArray.join(EffArray.map(String)(shades), " "),
  driver: (shades, observe) =>
    Effect.runPromise(
      runHeadless(shades).pipe(
        Effect.tap((seen) =>
          Effect.sync(() => {
            observe("faces", EffArray.join(EffArray.map(String)(seen), " "));
          }),
        ),
        Effect.asVoid,
      ),
    ),
  check: (_plan, observations, expected) => {
    for (const { checkpoint, value } of observations) {
      if (value !== expected) {
        return differs(checkpoint, "face depths", value, expected) ?? pass;
      }
    }
    return pass;
  },
});
