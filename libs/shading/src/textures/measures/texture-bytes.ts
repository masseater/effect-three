import { Option, String as EffString } from "effect";

import { levelLayout, sourceTexelBytes, texelFormat } from "#/textures/texel-formats.ts";
import type { TextureFormat } from "#/types.ts";

/** @hime5 effect-three.textures.bytes.pvrtc-blocks */
const FEWEST_BLOCKS = 2;

/** @hime5 effect-three.textures.bytes.extent */
interface TextureExtent {
  readonly width: number;
  readonly height: number;
}

const heldExtent = (format: TextureFormat, extent: TextureExtent): TextureExtent => {
  if (!EffString.startsWith("pvrtc")(format)) {
    return extent;
  }
  const { blockWidth, blockHeight } = texelFormat(format);
  return {
    width: Math.max(extent.width, blockWidth * FEWEST_BLOCKS),
    height: Math.max(extent.height, blockHeight * FEWEST_BLOCKS),
  };
};

const blockTextureBytes = (format: TextureFormat, extent: TextureExtent): number => {
  const { bytesPerRow, rowsPerImage } = levelLayout(format, heldExtent(format, extent));
  return bytesPerRow * rowsPerImage;
};

export const textureByteLength = (format: TextureFormat, extent: TextureExtent): number =>
  sourceTexelBytes(format).pipe(
    Option.map((bytes) => bytes * extent.width * extent.height),
    Option.getOrElse(() => blockTextureBytes(format, extent)),
  );
