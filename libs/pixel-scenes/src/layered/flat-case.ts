import { NOTHING } from "@effect-three/numbers";
import { createRenderTarget, GpuRenderer } from "@effect-three/renderer/renderer";
import { Effect, Option } from "effect";
import { RenderTarget } from "three/webgpu";
import type { WebGPURenderer } from "three/webgpu";

import { FRAME_SIZE, nodeSurface } from "#/node-case.ts";

import { automatic, clearedTo, tinted } from "./clear-steps.ts";
import type { ClearedStep } from "./clear-steps.ts";
import { readPart } from "./target-parts.ts";
import type { TargetPart } from "./target-parts.ts";

type SurfaceCase = ReturnType<typeof nodeSurface>;

/** @hime5 effect-three.pixel-match.cleared-recipe */
export interface ClearedRecipe {
  readonly name: string;
  readonly samples?: number;
  readonly part?: TargetPart;
  readonly stencil?: boolean;
  readonly steps: readonly ClearedStep[];
}

/** @hime5 effect-three.pixel-match.cleared-screen */
const SCREEN = Option.getOrNull(Option.none());

/** @hime5 effect-three.pixel-match.cleared-untinted */
export const UNTINTED = tinted({ red: 0, green: 0, blue: 0 });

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

export const flatCase = ({
  name,
  stencil = false,
  samples = NOTHING,
  part = "color",
  steps,
}: ClearedRecipe): SurfaceCase => {
  const size = { width: FRAME_SIZE, height: FRAME_SIZE };
  const upstreamTarget = new RenderTarget(FRAME_SIZE, FRAME_SIZE, {
    stencilBuffer: stencil,
    samples,
  });
  const portTarget = createRenderTarget({ ...size, id: name, stencilBuffer: stencil, samples });
  const drawn = { upstream: upstreamTarget, port: portTarget };
  return {
    ...nodeSurface({
      name,
      ...readPart(drawn, part),
    }),
    before: { upstream: runUpstream(upstreamTarget, steps), port: runPort(portTarget, steps) },
  };
};
