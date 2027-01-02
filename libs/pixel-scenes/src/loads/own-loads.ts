import {
  createAnimationLoader,
  createAudioLoader,
  createBufferGeometryLoader,
  createCompressedTextureLoader,
  createDataTextureLoader,
  createFileLoader,
  createImageBitmapLoader,
  createImageLoader,
  createTextureLoader,
} from "@effect-three/io/loaders";
import type { createLoadingManager } from "@effect-three/io/loaders";
import { CUBE_FACES } from "@effect-three/numbers";
import { Array as EffArray, Effect } from "effect";

import { BLOCK_SHAPES, TEXELS, TEXEL_SIZE } from "./blocks.ts";
import type { LoadKind } from "./scripts.ts";

/** @hime5 effect-three.pixel-match.load-watcher */
export interface LoadWatcher {
  readonly onLoad: (loaded: unknown) => void;
  readonly onProgress: () => void;
}

type Manager = ReturnType<typeof createLoadingManager>;

/** @hime5 pixel-scenes.loads.own-loads.own-load */
type OwnLoad = (manager: Manager, url: string, watcher: LoadWatcher) => Effect.Effect<boolean>;

const loadBlocks =
  (kind: keyof typeof BLOCK_SHAPES): OwnLoad =>
  (manager, url, watcher) => {
    const blocks = { ...TEXEL_SIZE, ...BLOCK_SHAPES[kind], format: "bc7-rgba-unorm" } as const;
    const loader = createCompressedTextureLoader(() => Effect.succeed(blocks), manager);
    if (kind === "faceBlocks") {
      const urls = EffArray.makeBy(CUBE_FACES, (face) => `${url}#${String(face)}`);
      return Effect.isSuccess(loader.load(urls, watcher));
    }
    return Effect.isSuccess(loader.load(url, watcher));
  };

/** @hime5 effect-three.pixel-match.own-loads */
export const OWN_LOADS: Readonly<Record<LoadKind, OwnLoad>> = {
  image: (manager, url, watcher) => Effect.isSuccess(createImageLoader(manager).load(url, watcher)),
  bitmap: (manager, url, watcher) =>
    Effect.isSuccess(createImageBitmapLoader(manager).load(url, watcher)),
  texture: (manager, url, watcher) =>
    Effect.isSuccess(createTextureLoader(manager).load(url, watcher)),
  sound: (manager, url, watcher) => Effect.isSuccess(createAudioLoader(manager).load(url, watcher)),
  text: (manager, url, watcher) =>
    Effect.isSuccess(createFileLoader("text", manager).load(url, watcher)),
  latinText: (manager, url, watcher) =>
    createFileLoader("text", manager)
      .setMimeType("text/plain; charset=windows-1252")
      .load(url, watcher)
      .pipe(Effect.isSuccess),
  json: (manager, url, watcher) =>
    Effect.isSuccess(createFileLoader("json", manager).load(url, watcher)),
  bytes: (manager, url, watcher) =>
    Effect.isSuccess(createFileLoader("arraybuffer", manager).load(url, watcher)),
  blob: (manager, url, watcher) =>
    Effect.isSuccess(createFileLoader("blob", manager).load(url, watcher)),
  markup: (manager, url, watcher) =>
    createFileLoader("document", manager)
      .setMimeType("text/html")
      .load(url, watcher)
      .pipe(Effect.isSuccess),
  clips: (manager, url, watcher) =>
    Effect.isSuccess(createAnimationLoader(manager).load(url, watcher)),
  geometry: (manager, url, watcher) =>
    Effect.isSuccess(createBufferGeometryLoader(manager).load(url, watcher)),
  texels: (manager, url, watcher) =>
    createDataTextureLoader(() => Effect.succeed({ ...TEXEL_SIZE, data: TEXELS }), manager)
      .load(url, watcher)
      .pipe(Effect.isSuccess),
  flatBlocks: loadBlocks("flatBlocks"),
  sharpBlocks: loadBlocks("sharpBlocks"),
  cubeBlocks: loadBlocks("cubeBlocks"),
  faceBlocks: loadBlocks("faceBlocks"),
};
