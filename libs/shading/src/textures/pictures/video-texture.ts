import { Option } from "effect";

import type { TextureHandleOptions } from "#/textures/handle-base.ts";

import { VideoFrameTextureCore } from "./video-frame-texture.ts";
import type { VideoFrameTextureHandle } from "./video-frame-texture.ts";

/** @hime5 effect-three.textures.live.video-player */
interface VideoPlayer {
  readonly width: number;
  readonly height: number;
  readonly videoWidth: number;
  readonly videoHeight: number;
  readonly readyState: number;
  readonly requestVideoFrameCallback: (onFrame: () => void) => number;
  readonly cancelVideoFrameCallback: (request: number) => void;
}

/** @hime5 effect-three.textures.live.video-options */
interface VideoTextureOptions extends Omit<TextureHandleOptions, "source" | "width" | "height"> {
  readonly source: VideoPlayer;
}

/** @hime5 effect-three.textures.live.current-frame-ready */
const CURRENT_FRAME_READY = 2;

class VideoTextureCore extends VideoFrameTextureCore {
  readonly #player: VideoPlayer;
  #request: Option.Option<number> = Option.none();

  public constructor({ source, ...options }: VideoTextureOptions) {
    super(options);
    this.#player = source;
    if (source.readyState >= CURRENT_FRAME_READY) {
      this.setFrame(source);
    }
    this.#awaitFrame();
  }

  #awaitFrame(): void {
    this.#request = Option.some(
      this.#player.requestVideoFrameCallback(() => {
        this.setFrame(this.#player);
        this.#awaitFrame();
      }),
    );
  }

  public override dispose(): void {
    if (Option.isSome(this.#request)) {
      this.#player.cancelVideoFrameCallback(this.#request.value);
      this.#request = Option.none();
    }
    super.dispose();
  }
}

export const createVideoTexture = (options: VideoTextureOptions): VideoFrameTextureHandle =>
  new VideoTextureCore(options);
