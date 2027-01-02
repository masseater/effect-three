/** @hime5 effect-three.types.mutable-vec2 */
export interface MutableVec2 {
  x: number;
  y: number;
}

/** @hime5 effect-three.types.canvas-texture-source */
export interface CanvasTextureSource {
  readonly width: number;
  readonly height: number;
}

/** @hime5 effect-three.types.video-frame-source */
export interface VideoFrameSource {
  readonly displayWidth: number;
  readonly displayHeight: number;
}

/** @hime5 effect-three.types.picture-source */
export type PictureSource = CanvasTextureSource | VideoFrameSource;
