import { GpuRenderer, createRenderTarget } from "@effect-three/renderer/renderer";
import { createDepthTexture } from "@effect-three/shading/textures";
import { tslTexture, tslVec3 } from "@effect-three/tsl/tsl";
import { Effect, Option, Predicate } from "effect";
import { texture, vec3 } from "three/tsl";
import { DepthTexture, RenderTarget } from "three/webgpu";
import type { FramebufferTexture, WebGPURenderer } from "three/webgpu";

import { FRAME_SIZE, PORT, UPSTREAM, nodeSurface } from "#/node-case.ts";

import { portBox, upstreamBox } from "./copied-box.ts";

type SurfaceCase = ReturnType<typeof nodeSurface>;

/** @hime5 effect-three.pixel-match.copied-depth-screen */
const SCREEN = Option.getOrNull(Option.none());

const isCopyTarget = Predicate.compose(
  Predicate.isObject,
  (source): source is FramebufferTexture & typeof source =>
    Predicate.hasProperty(source, "isDepthTexture"),
);

const upstreamDepth = (): Readonly<{
  copied: DepthTexture;
  draw: (renderer: WebGPURenderer) => void;
}> => {
  const copied = new DepthTexture(FRAME_SIZE, FRAME_SIZE);
  const depthTexture = new DepthTexture(FRAME_SIZE, FRAME_SIZE);
  const target = new RenderTarget(FRAME_SIZE, FRAME_SIZE, { depthTexture });
  const { scene, camera } = upstreamBox();
  return {
    copied,
    draw: (renderer): void => {
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      if (isCopyTarget(copied)) {
        renderer.copyFramebufferToTexture(copied);
      }
      renderer.setRenderTarget(SCREEN);
    },
  };
};

const depthCase = (): SurfaceCase => {
  const ahead = upstreamDepth();
  const size = { width: FRAME_SIZE, height: FRAME_SIZE } as const;
  const copied = createDepthTexture({ id: "copied-depth", ...size });
  const target = createRenderTarget({ ...size, depthTexture: createDepthTexture(size) });
  const shown = nodeSurface({
    name: "a copied depth",
    upstream: vec3(texture(ahead.copied, UPSTREAM.uv).r),
    port: tslVec3(tslTexture(copied, PORT.uv).x),
  });
  return {
    ...shown,
    before: {
      upstream: ahead.draw,
      port: Effect.gen(function* copyDepth() {
        const renderer = yield* GpuRenderer;
        yield* renderer.setRenderTarget(target);
        yield* renderer.renderScene(portBox());
        yield* renderer.copyFramebufferToTexture(copied);
        yield* renderer.setRenderTarget(SCREEN);
      }).pipe(Effect.orDie),
    },
  };
};

/** @hime5 effect-three.pixel-match.copied-depth-cases */
export const COPIED_DEPTH_CASES: readonly SurfaceCase[] = [depthCase()];
