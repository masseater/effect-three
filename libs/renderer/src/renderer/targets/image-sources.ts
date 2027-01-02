import { NOTHING } from "@effect-three/numbers";
import { Option, Predicate } from "effect";

import type { TextureInput } from "#/types.ts";

import { isTextureHandle } from "./targets.ts";

const isHtmlCanvasSource = Predicate.compose(
  Predicate.isObjectKeyword,
  (val): val is HTMLCanvasElement =>
    typeof HTMLCanvasElement !== "undefined" && val instanceof HTMLCanvasElement,
);

const isOffscreenCanvasSource = Predicate.compose(
  Predicate.isObjectKeyword,
  (val): val is OffscreenCanvas =>
    typeof OffscreenCanvas !== "undefined" && val instanceof OffscreenCanvas,
);

const isBitmapSource = Predicate.compose(
  Predicate.isObjectKeyword,
  (val): val is ImageBitmap => typeof ImageBitmap !== "undefined" && val instanceof ImageBitmap,
);

const isImageDataSource = Predicate.compose(
  Predicate.isObjectKeyword,
  (val): val is ImageData => typeof ImageData !== "undefined" && val instanceof ImageData,
);

const isHtmlImageSource = Predicate.compose(
  Predicate.isObjectKeyword,
  (val): val is HTMLImageElement =>
    typeof HTMLImageElement !== "undefined" && val instanceof HTMLImageElement,
);

const isHtmlVideoSource = Predicate.compose(
  Predicate.isObjectKeyword,
  (val): val is HTMLVideoElement =>
    typeof HTMLVideoElement !== "undefined" && val instanceof HTMLVideoElement,
);

const isVideoFrameSource = Predicate.compose(
  Predicate.isObjectKeyword,
  (val): val is VideoFrame => typeof VideoFrame !== "undefined" && val instanceof VideoFrame,
);

const isCanvasSource = Predicate.or(isHtmlCanvasSource, isOffscreenCanvasSource);

const isPixelSource = Predicate.or(isBitmapSource, isImageDataSource);

const isVideoSource = Predicate.or(isHtmlVideoSource, isVideoFrameSource);

const isElementSource = Predicate.or(isHtmlImageSource, isVideoSource);

export const isExternalImageSource = Predicate.or(
  Predicate.or(isCanvasSource, isPixelSource),
  isElementSource,
);

export const isPictureKind = ({ kind }: Pick<TextureInput, "kind">): boolean =>
  kind === "canvas" || kind === "video";

export const isFilledByOthers = ({ kind }: Pick<TextureInput, "kind">): boolean =>
  kind === "external" || kind === "framebuffer";

export const borrowedTexture = (input: TextureInput): Option.Option<object> => {
  if (isTextureHandle(input) && input.kind === "external") {
    return Option.fromUndefinedOr(input.sourceTexture);
  }
  return Option.none();
};

/** @hime5 effect-three.renderer.image-sources.image */
export type ExternalImage = Extract<TexImageSource, GPUCopyExternalImageSource>;

/** @hime5 effect-three.renderer.image-sources.placed-image */
export interface PlacedImage {
  readonly layer: number;
  readonly image: ExternalImage;
}

const facesWithImages = (input: TextureInput): readonly (readonly [number, unknown])[] => {
  if (!isTextureHandle(input)) {
    return [];
  }
  if (isPictureKind(input) && "source" in input) {
    return [[NOTHING, input.source]];
  }
  if (input.kind === "cube" && "faceSources" in input) {
    return [...input.faceSources];
  }
  return [];
};

export const placedImages = (input: TextureInput): readonly PlacedImage[] => {
  const placed: PlacedImage[] = [];
  for (const [layer, image] of facesWithImages(input)) {
    if (isExternalImageSource(image)) {
      placed.push({ layer, image });
    }
  }
  return placed;
};
