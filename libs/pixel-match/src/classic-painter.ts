import { ONE, ZERO } from "@effect-three/core/numbers";
import { Effect } from "effect";
import { WebGLRenderer } from "three";
import type { PerspectiveCamera, Scene } from "three/webgpu";

import { FRAME_SIZE, readCanvas } from "./pixels.ts";

export const paintClassic = (
  scene: Scene,
  camera: PerspectiveCamera,
): Effect.Effect<ArrayLike<number>> =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const renderer = new WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
      renderer.setSize(FRAME_SIZE, FRAME_SIZE, false);
      renderer.setClearColor(ZERO, ONE);
      return renderer;
    }),
    (renderer) =>
      Effect.sync(() => {
        renderer.dispose();
      }),
  ).pipe(
    Effect.flatMap((renderer) => {
      renderer.render(scene, camera);
      return readCanvas(renderer.domElement);
    }),
    Effect.scoped,
  );
