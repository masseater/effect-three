import { BYTE_MAX, CUBE_FACES, MIDPOINT, STEP, TWICE, WHOLE } from "@effect-three/numbers";
import {
  GpuRenderer,
  createRenderTarget,
  sliceRenderTarget,
} from "@effect-three/renderer/renderer";
import { createNodeMaterial } from "@effect-three/shading/materials";
import { createCubeRenderTarget } from "@effect-three/shading/textures";
import {
  tslCubeTexture,
  tslFloor,
  tslTexture,
  tslTexture3D,
  tslUv,
  tslVec4,
} from "@effect-three/tsl/tsl";
import { Array as EffArray, Effect, Option } from "effect";
import { cubeTexture, float, floor, int, texture, texture3D, uv, vec4 } from "three/tsl";
import {
  CubeRenderTarget,
  LinearFilter,
  LinearMipmapLinearFilter,
  NearestFilter,
  NodeMaterial,
  QuadMesh,
  RenderTarget,
  RenderTarget3D,
} from "three/webgpu";
import type { Node, WebGPURenderer } from "three/webgpu";

import { PORT, UPSTREAM, nodeSurface } from "#/node-case.ts";

import { OFF_EDGE } from "./off-edge.ts";

type SurfaceCase = ReturnType<typeof nodeSurface>;

type PortSlice = Parameters<typeof sliceRenderTarget>[0];

/** @hime5 effect-three.pixel-match.drawn-extent */
const EXTENT = { width: 48, height: 32, depth: 3, cube: 32 } as const;

/** @hime5 effect-three.pixel-match.drawn-place */
interface DrawnPlace {
  readonly layer: number;
  readonly level: number;
}

/** @hime5 effect-three.pixel-match.drawn-filters */
const FILTERS = {
  linear: LinearFilter,
  nearest: NearestFilter,
  "linear-mipmap-linear": LinearMipmapLinearFilter,
} as const;

/** @hime5 effect-three.pixel-match.drawn-magnification */
type Magnification = "linear" | "nearest";

/** @hime5 effect-three.pixel-match.drawn-recipe */
interface DrawnRecipe {
  readonly name: string;
  readonly places: readonly DrawnPlace[];
  readonly minFilter: keyof typeof FILTERS;
  readonly magFilter: Magnification;
  readonly mipmaps: boolean;
  readonly mipmapsAutoUpdate: boolean;
}

/** @hime5 effect-three.pixel-match.drawn-sides */
interface DrawnSides {
  readonly upstreamTarget: RenderTarget;
  readonly portTarget: PortSlice;
  readonly upstream: Node | Node<"vec3">;
  readonly port: Parameters<typeof nodeSurface>[0]["port"];
}

/** @hime5 effect-three.pixel-match.drawn-screen */
const SCREEN = Option.getOrNull(Option.none());

/** @hime5 effect-three.pixel-match.drawn-shade */
const SHADE = { layer: 41, level: 67 } as const;

const shadeOf = ({ layer, level }: DrawnPlace): number =>
  (((layer + STEP) * SHADE.layer + level * SHADE.level) % BYTE_MAX) / BYTE_MAX;

const fillUpstream =
  (target: RenderTarget, places: readonly DrawnPlace[]) =>
  (renderer: WebGPURenderer): void => {
    for (const place of places) {
      const material = new NodeMaterial();
      material.fragmentNode = vec4(uv(), shadeOf(place), WHOLE);
      renderer.setRenderTarget(target, place.layer, place.level);
      new QuadMesh(material).render(renderer);
    }
    renderer.setRenderTarget(SCREEN);
  };

const fillPort = (
  name: string,
  target: PortSlice,
  places: readonly DrawnPlace[],
): Effect.Effect<void, never, GpuRenderer> =>
  GpuRenderer.pipe(
    Effect.flatMap((renderer) =>
      Effect.forEach(
        places,
        (place) => {
          const material = createNodeMaterial({
            id: `${name} ${String(place.layer)} ${String(place.level)}`,
            toneMapped: false,
            outputNode: tslVec4(tslUv(), shadeOf(place), WHOLE),
          });
          return renderer.renderFullscreenQuad(sliceRenderTarget(target, place), material);
        },
        { concurrency: 1, discard: true },
      ),
    ),
  );

const drawnCase = (
  { name, places }: DrawnRecipe,
  { upstream, port, upstreamTarget, portTarget }: DrawnSides,
): SurfaceCase => ({
  ...nodeSurface({ name, upstream, port }),
  before: {
    upstream: fillUpstream(upstreamTarget, places),
    port: fillPort(name, portTarget, places),
  },
});

const upstreamSampling = (
  recipe: DrawnRecipe,
): NonNullable<ConstructorParameters<typeof RenderTarget>[2]> => ({
  minFilter: FILTERS[recipe.minFilter],
  magFilter: FILTERS[recipe.magFilter],
  generateMipmaps: recipe.mipmaps,
});

const portSampling = ({
  minFilter,
  magFilter,
  mipmaps,
  mipmapsAutoUpdate,
}: DrawnRecipe): NonNullable<Parameters<typeof createRenderTarget>[0]> => ({
  attachments: [{ name: "output", format: "rgba8unorm", filter: minFilter }],
  magFilter,
  mipmaps,
  mipmapsAutoUpdate,
});

const layersFrom = (count: number): readonly DrawnPlace[] =>
  EffArray.makeBy(count, (layer) => ({ layer, level: 0 }));

/** @hime5 effect-three.pixel-match.drawn-plain */
const PLAIN = {
  minFilter: "linear",
  magFilter: "linear",
  mipmaps: false,
  mipmapsAutoUpdate: true,
} as const;

const arrayCase = (given: Partial<DrawnRecipe> & Pick<DrawnRecipe, "name">): SurfaceCase => {
  const recipe = { ...PLAIN, places: layersFrom(EXTENT.depth), ...given };
  const { width, height, depth } = EXTENT;
  const upstreamTarget = new RenderTarget(width, height, { ...upstreamSampling(recipe), depth });
  const portTarget = createRenderTarget({
    ...portSampling(recipe),
    id: recipe.name,
    shape: "array",
    width,
    height,
    depth,
  });
  const along = floor(UPSTREAM.uv.x.mul(depth));
  const layer = tslFloor(PORT.uv.x.mul(depth));
  return drawnCase(recipe, {
    upstreamTarget,
    portTarget,
    upstream: texture(upstreamTarget.texture, UPSTREAM.uv).depth(int(along)).rgb,
    port: tslTexture(portTarget.texture, PORT.uv).depth(layer).rgb,
  });
};

const volumeCase = (given: Partial<DrawnRecipe> & Pick<DrawnRecipe, "name">): SurfaceCase => {
  const recipe = { ...PLAIN, places: layersFrom(EXTENT.depth), ...given };
  const { width, height, depth } = EXTENT;
  const sampling = upstreamSampling(recipe);
  const upstreamTarget = new RenderTarget3D(width, height, depth, sampling);
  const portTarget = createRenderTarget({
    ...portSampling(recipe),
    id: recipe.name,
    shape: "volume",
    width,
    height,
    depth,
  });
  return drawnCase(recipe, {
    upstreamTarget,
    portTarget,
    upstream: texture3D(upstreamTarget.texture, UPSTREAM.unit).rgb,
    port: tslTexture3D(portTarget.texture, PORT.unit).rgb,
  });
};

/** @hime5 effect-three.pixel-match.drawn-level-recipe */
interface LevelRecipe extends Partial<DrawnRecipe> {
  readonly name: string;
  readonly readLevel: number;
}

const levelCase = ({ readLevel, ...given }: LevelRecipe): SurfaceCase => {
  const recipe: DrawnRecipe = {
    ...PLAIN,
    places: layersFrom(WHOLE),
    minFilter: "linear-mipmap-linear",
    mipmaps: true,
    ...given,
  };
  const { width, height } = EXTENT;
  const upstreamTarget = new RenderTarget(width, height, upstreamSampling(recipe));
  upstreamTarget.texture.mipmapsAutoUpdate = recipe.mipmapsAutoUpdate;
  const portTarget = createRenderTarget({
    ...portSampling(recipe),
    id: recipe.name,
    width,
    height,
  });
  return drawnCase(recipe, {
    upstreamTarget,
    portTarget,
    upstream: texture(upstreamTarget.texture, UPSTREAM.uv).level(float(readLevel)).rgb,
    port: tslTexture(portTarget.texture, PORT.uv).level(readLevel).rgb,
  });
};

const cubeCase = (given: Partial<DrawnRecipe> & Pick<DrawnRecipe, "name">): SurfaceCase => {
  const recipe = { ...PLAIN, places: layersFrom(CUBE_FACES), ...given };
  const upstreamTarget = new CubeRenderTarget(EXTENT.cube, upstreamSampling(recipe));
  const portTarget = createCubeRenderTarget({
    id: recipe.name,
    size: EXTENT.cube,
    mipmaps: recipe.mipmaps,
  });
  return drawnCase(recipe, {
    upstreamTarget,
    portTarget,
    upstream: cubeTexture(upstreamTarget.texture, OFF_EDGE.upstream).rgb,
    port: tslCubeTexture(portTarget.texture, OFF_EDGE.port).rgb,
  });
};

/** @hime5 effect-three.pixel-match.drawn-cases */
export const DRAWN_CASES: readonly SurfaceCase[] = [
  arrayCase({ name: "drawn array layers" }),
  arrayCase({ name: "drawn nearest array layers", minFilter: "nearest", magFilter: "nearest" }),
  arrayCase({
    name: "drawn array layers with levels",
    minFilter: "linear-mipmap-linear",
    mipmaps: true,
  }),
  volumeCase({ name: "drawn volume slices" }),
  volumeCase({ name: "drawn nearest volume slices", minFilter: "nearest", magFilter: "nearest" }),
  levelCase({ name: "a rebuilt level", readLevel: TWICE }),
  levelCase({ name: "a target between levels", readLevel: WHOLE + MIDPOINT }),
  levelCase({
    name: "a level drawn by hand",
    readLevel: WHOLE,
    mipmapsAutoUpdate: false,
    places: [
      { layer: 0, level: 0 },
      { layer: 0, level: 1 },
    ],
  }),
  cubeCase({ name: "drawn cube faces" }),
];
