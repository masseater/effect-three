import {
  createCubeTextureLoader,
  createImageBitmapLoader,
  createTextureLoader,
} from "@effect-three/io/loaders";
import { basicMaterial, standardMaterial } from "@effect-three/shading/materials";
import { createCanvasTexture } from "@effect-three/shading/textures";
import { Effect } from "effect";
import {
  CubeTextureLoader,
  ImageBitmapLoader,
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial,
  SRGBColorSpace,
  Texture,
  TextureLoader,
} from "three/webgpu";

import { ALL_LIGHTS } from "#/materials/index.ts";
import type { SurfaceCase } from "#/scenes.ts";

import { PICTURES } from "./pictures.ts";

const fromUpstream = <TFile>(load: () => Promise<TFile>): Effect.Effect<TFile> =>
  Effect.promise(load);

const upstreamBitmap = (bitmap: ImageBitmap): Texture =>
  Object.assign(new Texture(bitmap), { flipY: false, needsUpdate: true });

/** @hime5 effect-three.pixel-match.upstream-loads */
const UPSTREAM_LOADS = {
  solid: fromUpstream(() => new TextureLoader().loadAsync(PICTURES.solid)),
  sheer: fromUpstream(() => new TextureLoader().loadAsync(PICTURES.sheer)),
  cube: fromUpstream(() => new CubeTextureLoader().loadAsync([...PICTURES.faces])),
  bitmap: fromUpstream(() => new ImageBitmapLoader().loadAsync(PICTURES.sheer)).pipe(
    Effect.map(upstreamBitmap),
  ),
} as const;

/** @hime5 effect-three.pixel-match.port-loads */
const PORT_LOADS = {
  solid: createTextureLoader().load(PICTURES.solid),
  sheer: createTextureLoader().load(PICTURES.sheer),
  cube: createCubeTextureLoader().load(PICTURES.faces),
  bitmap: createImageBitmapLoader()
    .load(PICTURES.sheer)
    .pipe(Effect.map((source) => createCanvasTexture({ source, flipY: false }))),
} as const;

/** @hime5 effect-three.pixel-match.upstream-pictures */
const UPSTREAM = await Effect.runPromise(Effect.all(UPSTREAM_LOADS, { concurrency: "unbounded" }));

/** @hime5 effect-three.pixel-match.port-pictures */
const PORT = await Effect.runPromise(Effect.all(PORT_LOADS, { concurrency: "unbounded" }));

UPSTREAM.solid.colorSpace = SRGBColorSpace;
PORT.solid.colorSpace = "srgb";

const pictured = (name: string, picture: "solid" | "sheer" | "bitmap"): SurfaceCase => ({
  name,
  upstream: () => new MeshBasicNodeMaterial({ map: UPSTREAM[picture], transparent: true }),
  port: (id) => basicMaterial({ id, map: PORT[picture], transparent: true }),
  lights: [],
});

/** @hime5 effect-three.pixel-match.loaded-cases */
export const LOADED_CASES: readonly SurfaceCase[] = [
  pictured("loaded picture", "solid"),
  pictured("loaded sheer picture", "sheer"),
  pictured("loaded bitmap", "bitmap"),
  {
    name: "loaded cube mirror",
    upstream: () => new MeshBasicNodeMaterial({ envMap: UPSTREAM.cube }),
    port: (id) => basicMaterial({ id, envMap: PORT.cube }),
    lights: [],
  },
  {
    name: "chrome in a loaded cube",
    upstream: () =>
      new MeshStandardNodeMaterial({ envMap: UPSTREAM.cube, metalness: 1, roughness: 0.3 }),
    port: (id) => standardMaterial({ id, envMap: PORT.cube, metalness: 1, roughness: 0.3 }),
    lights: ALL_LIGHTS,
  },
];
