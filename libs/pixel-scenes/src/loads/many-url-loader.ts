import type { CompressedTexture, Loader } from "three";

/** @hime5 effect-three.pixel-match.load-callbacks */
export type LoadCallbacks = readonly [
  onLoad: (loaded: unknown) => void,
  onProgress: () => void,
  onError: () => void,
];

/** @hime5 effect-three.pixel-match.many-url-loader */
export type ManyUrlLoader = Loader<CompressedTexture, string | readonly string[]>;
