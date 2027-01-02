import { CUBE_FACES } from "@effect-three/numbers";
import { GpuRenderer, sliceRenderTarget } from "@effect-three/renderer/renderer";
import type { createCubeRenderTarget } from "@effect-three/shading/textures";
import { createCubeCamera } from "@effect-three/spatial/cameras";
import { Array as EffArray, Effect, Option } from "effect";
import { CubeCamera } from "three/webgpu";
import type { CubeRenderTarget, WebGPURenderer } from "three/webgpu";

import { portSurroundings, upstreamSurroundings } from "#/environment/index.ts";

import { boxed } from "./clear-steps.ts";

/** @hime5 effect-three.pixel-match.depth-cube-lens */
export const LENS = { near: 0.5, far: 40, size: 128 } as const;

/** @hime5 effect-three.pixel-match.depth-cube-place */
const PLACE = { x: 0.31, y: -0.22, zz: 0.17 } as const;

/** @hime5 effect-three.pixel-match.depth-cube-screen */
const SCREEN = Option.getOrNull(Option.none());

/** @hime5 effect-three.pixel-match.depth-cube-box */
const BOX = { first: 0.7, growth: 0.13, color: { red: 1, green: 1, blue: 1 } } as const;

/** @hime5 pixel-scenes.layered.depth-cube-draws.face-boxes */
const faceBoxes = EffArray.makeBy(CUBE_FACES, (face) =>
  boxed({ id: `depth box ${String(face)}`, size: BOX.first + face * BOX.growth, color: BOX.color }),
);

export const drawUpstream = (target: CubeRenderTarget, isCaptured: boolean) => {
  const camera = new CubeCamera(LENS.near, LENS.far, target);
  camera.position.set(PLACE.x, PLACE.y, PLACE.zz);
  return (renderer: WebGPURenderer): void => {
    if (isCaptured) {
      camera.update(renderer, upstreamSurroundings());
      return;
    }
    for (const [face, box] of faceBoxes.entries()) {
      renderer.setRenderTarget(target, face);
      box.upstream(renderer);
    }
    renderer.setRenderTarget(SCREEN);
  };
};

export const drawPort = Effect.fn(function* drawPort(
  target: ReturnType<typeof createCubeRenderTarget>,
  isCaptured: boolean,
) {
  const renderer = yield* GpuRenderer;
  if (isCaptured) {
    const camera = createCubeCamera({ near: LENS.near, far: LENS.far, renderTarget: target });
    camera.position.copy(PLACE);
    yield* renderer.updateCubeCamera(camera, portSurroundings());
    return;
  }
  for (const [layer, box] of faceBoxes.entries()) {
    yield* renderer.setRenderTarget(sliceRenderTarget(target, { layer }));
    yield* box.port(renderer);
  }
  yield* renderer.setRenderTarget(SCREEN);
});
