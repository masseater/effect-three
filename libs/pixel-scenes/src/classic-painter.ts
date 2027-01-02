import { NOTHING, WHOLE } from "@effect-three/numbers";
import { Effect } from "effect";
import { WebGLRenderer } from "three";
import { PerspectiveCamera } from "three/webgpu";
import type { Scene } from "three/webgpu";

import { FRAME_SIZE, readCanvas } from "./pixels.ts";

export const paintClassic = (
  scene: Scene,
  camera: PerspectiveCamera,
): Effect.Effect<ArrayLike<number>> =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const renderer = new WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
      renderer.setSize(FRAME_SIZE, FRAME_SIZE, false);
      renderer.setClearColor(NOTHING, WHOLE);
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

/** @hime5 effect-three.pixel-match.center-view */
interface CenterView {
  readonly fov: number;
  readonly near: number;
  readonly far: number;
  readonly eye: Readonly<{ x: number; y: number; zz: number }>;
}

export const viewCenter = ({ fov, near, far, eye }: CenterView): PerspectiveCamera => {
  const camera = new PerspectiveCamera(fov, WHOLE, near, far);
  camera.position.set(eye.x, eye.y, eye.zz);
  camera.lookAt(NOTHING, NOTHING, NOTHING);
  return camera;
};
