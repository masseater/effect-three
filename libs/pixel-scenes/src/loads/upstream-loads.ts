import { CUBE_FACES } from "@effect-three/numbers";
import { Array as EffArray, Effect } from "effect";
import {
  AnimationLoader,
  AudioLoader,
  BufferGeometryLoader,
  CompressedTextureLoader,
  DataTextureLoader,
  FileLoader,
  ImageBitmapLoader,
  ImageLoader,
  TextureLoader,
} from "three";
import type { LoadingManager } from "three";

import { BLOCK_SHAPES, TEXELS, TEXEL_SIZE } from "./blocks.ts";
import type { LoadCallbacks, ManyUrlLoader } from "./many-url-loader.ts";
import type { LoadWatcher } from "./own-loads.ts";
import type { LoadKind } from "./scripts.ts";

/** @hime5 effect-three.pixel-match.upstream-loader */
interface UpstreamLoader {
  readonly load: (url: string, ...callbacks: LoadCallbacks) => unknown;
}

class TexelLoader extends DataTextureLoader {
  public readonly texels = TEXELS;

  public parse(): Readonly<{ width: number; height: number; data: Uint8Array }> {
    return { ...TEXEL_SIZE, data: this.texels };
  }
}

const blockLoader = (kind: keyof typeof BLOCK_SHAPES, manager: LoadingManager): ManyUrlLoader => {
  const { levels, levelCount, isCubemap } = BLOCK_SHAPES[kind];
  const blocks = { ...TEXEL_SIZE, mipmaps: levels, mipmapCount: levelCount, isCubemap };
  return Object.assign(new CompressedTextureLoader(manager), { parse: () => blocks });
};

const faceLoader = (manager: LoadingManager): UpstreamLoader => {
  const loader = blockLoader("faceBlocks", manager);
  return {
    load: (url, ...callbacks): void => {
      const urls = EffArray.makeBy(CUBE_FACES, (face) => `${url}#${String(face)}`);
      loader.load(urls, ...callbacks);
    },
  };
};

/** @hime5 effect-three.pixel-match.upstream-loaders */
const UPSTREAM_LOADERS: Readonly<Record<LoadKind, (manager: LoadingManager) => UpstreamLoader>> = {
  image: (manager) => new ImageLoader(manager),
  bitmap: (manager) => new ImageBitmapLoader(manager),
  texture: (manager) => new TextureLoader(manager),
  sound: (manager) => new AudioLoader(manager),
  text: (manager) => new FileLoader(manager),
  latinText: (manager) => new FileLoader(manager).setMimeType("text/plain; charset=windows-1252"),
  json: (manager) => new FileLoader(manager).setResponseType("json"),
  bytes: (manager) => new FileLoader(manager).setResponseType("arraybuffer"),
  blob: (manager) => new FileLoader(manager).setResponseType("blob"),
  markup: (manager) => new FileLoader(manager).setResponseType("document").setMimeType("text/html"),
  clips: (manager) => new AnimationLoader(manager),
  geometry: (manager) => new BufferGeometryLoader(manager),
  texels: (manager) => new TexelLoader(manager),
  flatBlocks: (manager) => blockLoader("flatBlocks", manager),
  sharpBlocks: (manager) => blockLoader("sharpBlocks", manager),
  cubeBlocks: (manager) => blockLoader("cubeBlocks", manager),
  faceBlocks: faceLoader,
};

export const loadUpstream = (
  kind: LoadKind,
  manager: LoadingManager,
  { url, watcher }: Readonly<{ url: string; watcher: LoadWatcher }>,
): Effect.Effect<boolean> =>
  Effect.callback((resume) => {
    UPSTREAM_LOADERS[kind](manager).load(
      url,
      (loaded) => {
        watcher.onLoad(loaded);
        resume(Effect.succeed(true));
      },
      watcher.onProgress,
      () => {
        resume(Effect.succeed(false));
      },
    );
  });
