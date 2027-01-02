import { ONE, ZERO } from "@effect-three/core/numbers";
import { GpuRenderer } from "@effect-three/renderer/renderer";
import { basicMaterial, standardMaterial } from "@effect-three/shading/materials";
import { createCubeRenderTarget } from "@effect-three/shading/textures";
import { createCubeCamera } from "@effect-three/spatial/cameras";
import { Array as EffArray, Effect } from "effect";
import {
  CubeCamera,
  CubeRenderTarget,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial,
  UnsignedByteType,
} from "three/webgpu";

import { portSurroundings, upstreamSurroundings } from "./environment-cases.ts";
import type { SurfaceCase } from "./scenes.ts";

/** @hime5 effect-three.pixel-match.capture-lens */
const LENS = { near: 0.1, far: 100, size: 256 } as const;

/** @hime5 effect-three.pixel-match.capture-places */
const PLACES = {
  middle: { x: 0, y: 0, zz: 0 },
  aside: { x: 0.83, y: -0.57, zz: 1.13 },
} as const;

/** @hime5 effect-three.pixel-match.capture-recipe */
interface CaptureRecipe {
  readonly name: string;
  readonly isMetal: boolean;
  readonly roughness: number;
  readonly isHalf: boolean;
  readonly hasMips: boolean;
  readonly stops: readonly (keyof typeof PLACES)[];
}

/** @hime5 effect-three.pixel-match.capture-formats */
const FORMATS = {
  true: { type: HalfFloatType, format: "rgba16float" },
  false: { type: UnsignedByteType, format: "rgba8unorm" },
} as const;

/** @hime5 effect-three.pixel-match.capture-filters */
const FILTERS = { true: LinearMipmapLinearFilter, false: LinearFilter } as const;

/** @hime5 effect-three.pixel-match.capture-turn */
const TURN = 0.43;

const upstreamCapture = (
  recipe: CaptureRecipe,
): Pick<SurfaceCase, "upstream"> & {
  readonly before: NonNullable<NonNullable<SurfaceCase["before"]>["upstream"]>;
} => {
  const target = new CubeRenderTarget(LENS.size, {
    type: FORMATS[`${recipe.isHalf}`].type,
    generateMipmaps: recipe.hasMips,
    minFilter: FILTERS[`${recipe.hasMips}`],
  });
  const camera = new CubeCamera(LENS.near, LENS.far, target);
  camera.rotation.y = TURN;
  return {
    upstream: (): ReturnType<SurfaceCase["upstream"]> => {
      if (recipe.isMetal) {
        const look = { metalness: ONE, roughness: recipe.roughness };
        return new MeshStandardNodeMaterial({ ...look, envMap: target.texture });
      }
      return new MeshBasicNodeMaterial({ envMap: target.texture });
    },
    before: (renderer): void => {
      const scene = upstreamSurroundings();
      for (const stop of recipe.stops) {
        const { x, y, zz } = PLACES[stop];
        camera.position.set(x, y, zz);
        camera.update(renderer, scene);
      }
    },
  };
};

const portCapture = (
  recipe: CaptureRecipe,
): Pick<SurfaceCase, "port"> & {
  readonly before: NonNullable<SurfaceCase["before"]>["port"];
} => {
  const target = createCubeRenderTarget({
    id: `capture-${recipe.name}`,
    size: LENS.size,
    format: FORMATS[`${recipe.isHalf}`].format,
    mipmaps: recipe.hasMips,
  });
  const camera = createCubeCamera({ near: LENS.near, far: LENS.far, renderTarget: target });
  camera.rotation.y = TURN;
  return {
    port: (id): ReturnType<SurfaceCase["port"]> => {
      if (recipe.isMetal) {
        const look = { metalness: ONE, roughness: recipe.roughness };
        return standardMaterial({ id, ...look, envMap: target.texture });
      }
      return basicMaterial({ id, envMap: target.texture });
    },
    before: GpuRenderer.pipe(
      Effect.flatMap((renderer) =>
        Effect.forEach(
          recipe.stops,
          (stop) => {
            camera.position.copy(PLACES[stop]);
            return renderer.updateCubeCamera(camera, portSurroundings());
          },
          { concurrency: ONE, discard: true },
        ),
      ),
    ),
  };
};

const captureCase = (recipe: CaptureRecipe): SurfaceCase => {
  const ahead = upstreamCapture(recipe);
  const own = portCapture(recipe);
  return {
    name: recipe.name,
    upstream: ahead.upstream,
    port: own.port,
    lights: [],
    before: { upstream: ahead.before, port: own.before },
  };
};

/** @hime5 effect-three.pixel-match.capture-plain */
const PLAIN = {
  isMetal: false,
  roughness: ZERO,
  isHalf: true,
  hasMips: false,
  stops: ["middle"],
} as const;

/** @hime5 effect-three.pixel-match.capture-recipes */
const RECIPES: readonly CaptureRecipe[] = [
  { ...PLAIN, name: "captured mirror" },
  { ...PLAIN, name: "captured mirror in bytes", isHalf: false },
  { ...PLAIN, name: "captured mirror with levels", hasMips: true, stops: ["aside"] },
  { ...PLAIN, name: "captured metal", isMetal: true, roughness: 0.3, stops: ["aside"] },
  {
    ...PLAIN,
    name: "captured metal after moving",
    isMetal: true,
    roughness: 0.1,
    stops: ["middle", "aside"],
  },
];

/** @hime5 effect-three.pixel-match.capture-cases */
export const CAPTURE_CASES: readonly SurfaceCase[] = EffArray.map(captureCase)(RECIPES);
