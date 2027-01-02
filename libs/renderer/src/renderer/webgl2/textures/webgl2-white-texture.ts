import { BYTE_MAX, NOTHING, WHOLE } from "@effect-three/numbers";
import { Option, Predicate } from "effect";

/** @hime5 effect-three.renderer.webgl2-tex.white-pixel */
const WHITE_PIXEL = new Uint8Array([BYTE_MAX, BYTE_MAX, BYTE_MAX, BYTE_MAX]);

export const createWhiteGlTex = (gl: WebGL2RenderingContext): Option.Option<WebGLTexture> => {
  const tex = gl.createTexture();
  if (Predicate.isNull(tex)) {
    return Option.none();
  }
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(
    gl.TEXTURE_2D,
    NOTHING,
    gl.RGBA8,
    WHOLE,
    WHOLE,
    NOTHING,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    WHITE_PIXEL,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  return Option.some(tex);
};
