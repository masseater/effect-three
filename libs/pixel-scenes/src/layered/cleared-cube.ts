import { GpuRenderer } from "@effect-three/renderer/renderer";
import { createCubeRenderTarget } from "@effect-three/shading/textures";
import { tslCubeTexture } from "@effect-three/tsl/tsl";
import { Effect } from "effect";
import { cubeTexture } from "three/tsl";
import { CubeRenderTarget } from "three/webgpu";

import { nodeSurface } from "#/node-case.ts";

import { tinted } from "./clear-steps.ts";
import { UNTINTED } from "./flat-case.ts";
import { OFF_EDGE } from "./off-edge.ts";

type SurfaceCase = ReturnType<typeof nodeSurface>;

/** @hime5 effect-three.pixel-match.cleared-tint */
export const TINT = { red: 0.3, green: 0.6, blue: 0.15 } as const;

/** @hime5 effect-three.pixel-match.cleared-cube-size */
const CUBE_SIZE = 32;

export const cubeCase = (name: string): SurfaceCase => {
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
