import { NOTHING, WHOLE } from "@effect-three/numbers";
import { webGl2BackendLive, webGpuBackendLive } from "@effect-three/renderer/renderer";
import type { GpuRenderer, detectGpuBackend } from "@effect-three/renderer/renderer";
import { Effect, ManagedRuntime } from "effect";
import type { Context, Scope } from "effect";
import { WebGPURenderer } from "three/webgpu";

import { FRAME_SIZE } from "./pixels.ts";

export { FRAME_SIZE, encodeTexels, readCanvas } from "./pixels.ts";

export type PixelBackend = Exclude<Effect.Success<typeof detectGpuBackend>, "headless">;

/** @hime5 effect-three.pixel-match.screen-wants */
interface ScreenWants {
  readonly antialias: boolean;
  readonly stencil: boolean;
}

export const makeUpstream = (
  backend: PixelBackend,
  wants: ScreenWants,
): Effect.Effect<WebGPURenderer, never, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.gen(function* start() {
      const renderer = new WebGPURenderer({
        forceWebGL: backend === "webgl2",
        ...wants,
      });
      renderer.setSize(FRAME_SIZE, FRAME_SIZE, false);
      renderer.setClearColor(NOTHING, WHOLE);
      yield* Effect.promise(() => renderer.init());
      return renderer;
    }),
    (renderer) => Effect.promise(() => Promise.resolve(renderer.dispose())),
  );

const portLayer = (
  canvas: HTMLCanvasElement,
  backend: PixelBackend,
  wants: ScreenWants,
): ReturnType<typeof webGpuBackendLive> => {
  canvas.width = FRAME_SIZE;
  canvas.height = FRAME_SIZE;
  const options = {
    canvas,
    width: FRAME_SIZE,
    height: FRAME_SIZE,
    toneMapping: "none",
    preserveDrawingBuffer: true,
    ...wants,
  } as const;
  if (backend === "webgl2") {
    return webGl2BackendLive(options);
  }
  return webGpuBackendLive(options);
};

export const acquirePort = Effect.fn(function* acquirePort(
  backend: PixelBackend,
  wants: ScreenWants,
): Effect.fn.Return<
  Readonly<{ canvas: HTMLCanvasElement; context: Context.Context<GpuRenderer> }>,
  never,
  Scope.Scope
> {
  const canvas = yield* Effect.sync(() => document.createElement("canvas"));
  const layer = portLayer(canvas, backend, wants);
  const runtime = yield* Effect.acquireRelease(
    Effect.sync(() => ManagedRuntime.make(layer)),
    (made) => made.disposeEffect,
  );
  const context = yield* Effect.orDie(runtime.contextEffect);
  return { canvas, context };
});
