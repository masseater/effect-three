import type { PictureSource } from "#/textures/contract.ts";
import { MutableTextureCore } from "#/textures/handle-base.ts";
import type { MutableTextureHandle, TextureHandleOptions } from "#/textures/handle-base.ts";
import { pictureSize } from "#/textures/picture-size.ts";

type VideoFrameTextureOptions = Omit<TextureHandleOptions, "source" | "width" | "height">;

/** @hime5 effect-three.textures.live.frame-handle */
export interface VideoFrameTextureHandle extends MutableTextureHandle {
  readonly kind: "video";
  setFrame: (frame: PictureSource) => void;
}

export class VideoFrameTextureCore
  extends MutableTextureCore<"video">
  implements VideoFrameTextureHandle
{
  public constructor(options: VideoFrameTextureOptions) {
    super("video", { minFilter: "linear", magFilter: "linear", mipmaps: false, ...options });
  }

  public setFrame(frame: PictureSource): void {
    const { width, height } = pictureSize(frame);
    this.source = frame;
    this.setSize(width, height);
  }
}

export const createVideoFrameTexture = (
  options: VideoFrameTextureOptions = {},
): VideoFrameTextureHandle => new VideoFrameTextureCore(options);
