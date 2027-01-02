import { BYTE_MAX } from "@effect-three/numbers";
import { GpuRenderer } from "@effect-three/renderer/renderer";
import { createCubeRenderTarget, dataTexture } from "@effect-three/shading/textures";
import { tslCubeTexture } from "@effect-three/tsl/tsl";
import { Array as EffArray, Effect } from "effect";
import { cubeTexture } from "three/tsl";
import { CubeRenderTarget, DataTexture, LinearFilter } from "three/webgpu";

import { nodeSurface } from "#/node-case.ts";

import { OFF_EDGE } from "./off-edge.ts";

type SurfaceCase = ReturnType<typeof nodeSurface>;

/** @hime5 effect-three.pixel-match.unrolled-cube-size */
const CUBE_SIZE = 32;

/** @hime5 effect-three.pixel-match.unrolled-name */
const NAME = "a cube from an equirectangular map";

/** @hime5 effect-three.pixel-match.unrolled-panorama */
const PANORAMA = { width: 64, height: 32 } as const;

const panoramaTexels = (): Uint8Array<ArrayBuffer> => {
  const { width, height } = PANORAMA;
  const texels = EffArray.makeBy(width * height, (index) => {
    const column = index % width;
    const row = Math.floor(index / width);
    return [
      (column / width) * BYTE_MAX,
      (row / height) * BYTE_MAX,
      Math.abs(Math.sin(column)) * BYTE_MAX,
      BYTE_MAX,
    ];
  });
  return Uint8Array.from(EffArray.flatten(texels));
};

const upstreamSheet = (): DataTexture => {
  const sheet = new DataTexture(panoramaTexels(), PANORAMA.width, PANORAMA.height);
  sheet.minFilter = LinearFilter;
  sheet.magFilter = LinearFilter;
  sheet.needsUpdate = true;
  return sheet;
};

const unrolledCase = (): SurfaceCase => {
  const sheet = upstreamSheet();
  const own = dataTexture({
    id: `${NAME} source`,
    ...PANORAMA,
    minFilter: "linear",
    magFilter: "linear",
    data: panoramaTexels(),
  });
  const upstreamTarget = new CubeRenderTarget(CUBE_SIZE);
  const portTarget = createCubeRenderTarget({ id: NAME, size: CUBE_SIZE });
  const shown = nodeSurface({
    name: NAME,
    upstream: cubeTexture(upstreamTarget.texture, OFF_EDGE.upstream).rgb,
    port: tslCubeTexture(portTarget.texture, OFF_EDGE.port).rgb,
  });
  return {
    ...shown,
    before: {
      upstream: (renderer): void => {
        upstreamTarget.fromEquirectangularTexture(renderer, sheet);
      },
      port: GpuRenderer.pipe(
        Effect.flatMap((renderer) => renderer.cubeFromEquirectangular(portTarget, own)),
      ),
    },
  };
};

/** @hime5 effect-three.pixel-match.unrolled-cases */
export const UNROLLED_CASES: readonly SurfaceCase[] = [unrolledCase()];
