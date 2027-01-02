import { Predicate } from "effect";

import type { PictureSource } from "./contract.ts";

/** @hime5 effect-three.textures.picture-size.extent */
interface PictureExtent {
  readonly width: number;
  readonly height: number;
}

/** @hime5 effect-three.textures.picture-size.video-element */
interface VideoExtent {
  readonly videoWidth: number;
  readonly videoHeight: number;
}

const isVideoExtent = Predicate.compose(
  Predicate.isObject,
  (source): source is VideoExtent & typeof source => Predicate.hasProperty(source, "videoWidth"),
);

export const pictureSize = (source: PictureSource): PictureExtent => {
  if ("displayWidth" in source) {
    return { width: source.displayWidth, height: source.displayHeight };
  }
  if (isVideoExtent(source)) {
    return { width: source.videoWidth, height: source.videoHeight };
  }
  return { width: source.width, height: source.height };
};
