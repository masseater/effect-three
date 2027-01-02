import { basicMaterial } from "@effect-three/shading/materials";
import { createVideoFrameTexture, createVideoTexture } from "@effect-three/shading/textures";
import { Effect, Option } from "effect";
import {
  MeshBasicNodeMaterial,
  SRGBColorSpace,
  VideoFrameTexture,
  VideoTexture,
} from "three/webgpu";

import { paintedCanvas } from "#/loaded/index.ts";
import type { SurfaceCase } from "#/scenes.ts";

/** @hime5 effect-three.pixel-match.live-canvas */
const CANVAS = await Effect.runPromise(paintedCanvas({ seed: 2, opacity: 1 }));

const frameOf = (canvas: HTMLCanvasElement): Option.Option<VideoFrame> => {
  if ("VideoFrame" in globalThis) {
    return Option.some(new globalThis.VideoFrame(canvas, { timestamp: 0 }));
  }
  return Option.none();
};

/** @hime5 effect-three.pixel-match.live-frame */
const FRAME = Option.getOrThrow(frameOf(CANVAS));

/** @hime5 effect-three.pixel-match.live-video */
const VIDEO = await Effect.runPromise(
  Effect.gen(function* play() {
    const video = document.createElement("video");
    video.muted = true;
    video.srcObject = CANVAS.captureStream();
    yield* Effect.promise(() => video.play());
    return video;
  }),
);

const frameCase = (): SurfaceCase => {
  const source = new VideoFrameTexture();
  source.colorSpace = SRGBColorSpace;
  source.setFrame(FRAME);
  const handle = createVideoFrameTexture({ id: "video-frame", colorSpace: "srgb" });
  handle.setFrame(FRAME);
  return {
    name: "a video frame",
    upstream: () => new MeshBasicNodeMaterial({ map: source }),
    port: (id) => basicMaterial({ id, map: handle }),
    lights: [],
  };
};

/** @hime5 effect-three.pixel-match.live-upstream-video */
const UPSTREAM_VIDEO = Object.assign(new VideoTexture(VIDEO), { colorSpace: SRGBColorSpace });

/** @hime5 effect-three.pixel-match.live-port-video */
const PORT_VIDEO = createVideoTexture({ id: "video", source: VIDEO, colorSpace: "srgb" });

await Effect.runPromise(
  Effect.callback<number>((resume) => {
    VIDEO.requestVideoFrameCallback((shownAt) => {
      resume(Effect.succeed(shownAt));
    });
    Effect.runFork(paintedCanvas({ seed: 2, opacity: 1 }, CANVAS));
  }),
);

/** @hime5 effect-three.pixel-match.live-video-case */
const VIDEO_CASE: SurfaceCase = {
  name: "a playing video",
  upstream: () => new MeshBasicNodeMaterial({ map: UPSTREAM_VIDEO }),
  port: (id) => basicMaterial({ id, map: PORT_VIDEO }),
  lights: [],
};

/** @hime5 effect-three.pixel-match.live-cases */
export const LIVE_CASES: readonly SurfaceCase[] = [frameCase(), VIDEO_CASE];
