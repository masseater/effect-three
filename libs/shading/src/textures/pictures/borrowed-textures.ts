import { MutableTextureCore } from "#/textures/handle-base.ts";
import type { MutableTextureHandle, TextureHandleOptions } from "#/textures/handle-base.ts";

/** @hime5 effect-three.textures.borrowed.external-options */
interface ExternalTextureOptions extends Omit<TextureHandleOptions, "source" | "data"> {
  readonly sourceTexture?: object | undefined;
}

/** @hime5 effect-three.textures.borrowed.external-handle */
interface ExternalTextureHandle extends MutableTextureHandle {
  readonly kind: "external";
  sourceTexture: object | undefined;
}

/** @hime5 effect-three.textures.borrowed.framebuffer-handle */
interface FramebufferTextureHandle extends MutableTextureHandle {
  readonly kind: "framebuffer";
}

class ExternalTextureCore extends MutableTextureCore<"external"> implements ExternalTextureHandle {
  public sourceTexture: object | undefined;

  public constructor({ sourceTexture, ...options }: ExternalTextureOptions) {
    super("external", { mipmaps: false, ...options });
    this.sourceTexture = sourceTexture;
  }
}

export const createExternalTexture = (
  options: ExternalTextureOptions = {},
): ExternalTextureHandle => new ExternalTextureCore(options);

export const createFramebufferTexture = (
  options: TextureHandleOptions = {},
): FramebufferTextureHandle =>
  new MutableTextureCore("framebuffer", {
    minFilter: "nearest",
    magFilter: "nearest",
    mipmaps: false,
    ...options,
  });
