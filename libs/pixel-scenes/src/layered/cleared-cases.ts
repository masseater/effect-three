import { createRenderTarget, GpuRenderer } from "@effect-three/renderer/renderer";
import { createCubeRenderTarget } from "@effect-three/shading/textures";
import { tslCubeTexture, tslTexture } from "@effect-three/tsl/tsl";
import { Array as EffArray, Effect, Option } from "effect";
import { cubeTexture, texture } from "three/tsl";
import { CubeRenderTarget, RenderTarget } from "three/webgpu";
import type { WebGPURenderer } from "three/webgpu";

import { FRAME_SIZE, PORT, UPSTREAM, nodeSurface } from "#/node-case.ts";

import { automatic, boxed, cleared, clearedTo, tinted } from "./clear-steps.ts";
import type { ClearedStep, DrawnBox } from "./clear-steps.ts";
import { OFF_EDGE } from "./off-edge.ts";
import { washed } from "./wash-step.ts";

type SurfaceCase = ReturnType<typeof nodeSurface>;

/** @hime5 effect-three.pixel-match.cleared-recipe */
interface ClearedRecipe {
  readonly name: string;
  readonly stencil?: boolean;
  readonly steps: readonly ClearedStep[];
}

/** @hime5 effect-three.pixel-match.cleared-tint */
const TINT = { red: 0.3, green: 0.6, blue: 0.15 } as const;

/** @hime5 effect-three.pixel-match.cleared-screen */
const SCREEN = Option.getOrNull(Option.none());

/** @hime5 effect-three.pixel-match.cleared-untinted */
const UNTINTED = tinted({ red: 0, green: 0, blue: 0 });

/** @hime5 effect-three.pixel-match.cleared-back-to-start */
const BACK_TO_START: readonly ClearedStep[] = [automatic({}), clearedTo({}), UNTINTED];

const runUpstream =
  (target: RenderTarget, steps: readonly ClearedStep[]) =>
  (renderer: WebGPURenderer): void => {
    renderer.setRenderTarget(target);
    for (const step of [...steps, ...BACK_TO_START]) {
      step.upstream(renderer);
    }
    renderer.setRenderTarget(SCREEN);
  };

const runPort = Effect.fn(function* runPort(
  target: ReturnType<typeof createRenderTarget>,
  steps: readonly ClearedStep[],
) {
  const renderer = yield* GpuRenderer;
  yield* renderer.setRenderTarget(target);
  yield* Effect.forEach([...steps, ...BACK_TO_START], (step) => step.port(renderer), {
    concurrency: 1,
    discard: true,
  });
  yield* renderer.setRenderTarget(SCREEN);
});

const flatCase = ({ name, stencil = false, steps }: ClearedRecipe): SurfaceCase => {
  const size = { width: FRAME_SIZE, height: FRAME_SIZE };
  const upstreamTarget = new RenderTarget(FRAME_SIZE, FRAME_SIZE, { stencilBuffer: stencil });
  const portTarget = createRenderTarget({ ...size, id: name, stencilBuffer: stencil });
  return {
    ...nodeSurface({
      name,
      upstream: texture(upstreamTarget.texture, UPSTREAM.uv).rgb,
      port: tslTexture(portTarget.texture, PORT.uv).rgb,
    }),
    before: { upstream: runUpstream(upstreamTarget, steps), port: runPort(portTarget, steps) },
  };
};

/** @hime5 effect-three.pixel-match.cleared-cube-size */
const CUBE_SIZE = 32;

const cubeCase = (name: string): SurfaceCase => {
  const upstreamTarget = new CubeRenderTarget(CUBE_SIZE);
  const portTarget = createCubeRenderTarget({ id: name, size: CUBE_SIZE, mipmaps: false });
  const tint = tinted(TINT);
  return {
    ...nodeSurface({
      name,
      upstream: cubeTexture(upstreamTarget.texture, OFF_EDGE.upstream).rgb,
      port: tslCubeTexture(portTarget.texture, OFF_EDGE.port).rgb,
    }),
    before: {
      upstream: (renderer): void => {
        tint.upstream(renderer);
        upstreamTarget.clear(renderer);
        UNTINTED.upstream(renderer);
      },
      port: Effect.gen(function* clearFaces() {
        const renderer = yield* GpuRenderer;
        yield* tint.port(renderer);
        yield* renderer.clearCubeTarget(portTarget);
        yield* UNTINTED.port(renderer);
      }),
    },
  };
};

/** @hime5 effect-three.pixel-match.cleared-near-box */
const NEAR_BOX: DrawnBox = {
  id: "near box",
  size: 1.2,
  color: { red: 0.9, green: 0.4, blue: 0.1 },
};

/** @hime5 effect-three.pixel-match.cleared-far-box */
const FAR_BOX: DrawnBox = { id: "far box", size: 0.9, color: { red: 0.1, green: 0.3, blue: 0.9 } };

/** @hime5 effect-three.pixel-match.cleared-recipes */
const RECIPES: readonly ClearedRecipe[] = [
  { name: "a cleared target", steps: [tinted(TINT), cleared({})] },
  {
    name: "a box over a kept picture",
    steps: [washed("kept"), automatic({ color: false }), boxed(NEAR_BOX)],
  },
  {
    name: "a box behind kept depth",
    steps: [
      tinted(TINT),
      boxed(NEAR_BOX),
      cleared({ depth: false, stencil: false }),
      automatic({ depth: false }),
      boxed({ ...NEAR_BOX, id: "wide box", size: 1.6 }),
      boxed(FAR_BOX),
    ],
  },
  {
    name: "a box after cleared depth",
    steps: [
      boxed(NEAR_BOX),
      cleared({ color: false }),
      automatic({ color: false, depth: false }),
      boxed(FAR_BOX),
    ],
  },
  {
    name: "a box cut by clear depth",
    steps: [tinted(TINT), clearedTo({ depth: 0.955 }), boxed(NEAR_BOX)],
  },
  {
    name: "a box through cleared stencil",
    stencil: true,
    steps: [
      tinted(TINT),
      clearedTo({ stencil: 3 }),
      boxed({ ...NEAR_BOX, id: "open box", stencilRef: 3 }),
      automatic({ color: false, stencil: false }),
      boxed({ ...FAR_BOX, id: "shut box", stencilRef: 2 }),
    ],
  },
  {
    name: "a target drawn before its depth was cleared",
    steps: [automatic({ depth: false }), tinted(TINT), boxed(NEAR_BOX)],
  },
];

/** @hime5 effect-three.pixel-match.cleared-cases */
export const CLEARED_CASES: readonly SurfaceCase[] = [
  ...EffArray.map(flatCase)(RECIPES),
  cubeCase("a cleared cube"),
];
