import { createRenderPipeline } from "@effect-three/renderer/postprocessing";
import { createRenderTarget, GpuRenderer } from "@effect-three/renderer/renderer";
import { Effect, Option } from "effect";

import { FRAME_SIZE } from "./pixels.ts";
import type { PortImage } from "./post-port.ts";

/** @hime5 effect-three.pixel-match.post-update.scratch */
const scratch = createRenderTarget({
  id: "pixel-match-scratch",
  width: FRAME_SIZE,
  height: FRAME_SIZE,
  format: "rgba16float",
});

export const updatePort = (image: PortImage): Effect.Effect<void, never, GpuRenderer> =>
  Effect.gen(function* update() {
    const renderer = yield* GpuRenderer;
    yield* renderer.setRenderTarget(scratch);
    const pipeline = createRenderPipeline(renderer, image, { outputColorTransform: false });
    yield* pipeline.render;
    pipeline.dispose();
    yield* renderer.setRenderTarget(Option.getOrNull(Option.none()));
  });
