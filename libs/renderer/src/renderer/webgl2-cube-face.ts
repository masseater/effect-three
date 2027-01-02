import { ZERO } from "@effect-three/core/numbers";
import { Option } from "effect";

import type { CubeRenderTargetHandle } from "#/types.ts";

import type { CubeFaceWrite } from "./scene-types.ts";
import type { WebGl2ResourceTracker } from "./webgl2-resources.ts";
import { GL_NULL } from "./webgl2-textures.ts";

/** @hime5 effect-three.renderer.webgl2-cube-face.host */
interface CubeFaceHost {
  readonly gl: WebGL2RenderingContext;
  readonly tracker: Pick<WebGl2ResourceTracker, "ensureRenderTarget" | "getTexture">;
}

const copyFace = (
  { gl, tracker }: CubeFaceHost,
  cube: WebGLTexture,
  { source, face, level }: CubeFaceWrite,
): void => {
  const drawn = tracker.ensureRenderTarget(source);
  if (Option.isNone(drawn)) {
    return;
  }
  const { framebuffer, width, height } = drawn.value;
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.readBuffer(gl.COLOR_ATTACHMENT0);
  gl.bindTexture(gl.TEXTURE_CUBE_MAP, cube);
  gl.copyTexSubImage2D(
    gl.TEXTURE_CUBE_MAP_POSITIVE_X + face,
    level,
    ZERO,
    ZERO,
    ZERO,
    ZERO,
    width,
    height,
  );
  gl.bindFramebuffer(gl.FRAMEBUFFER, GL_NULL);
};

export const writeGlCubeFace = (
  host: CubeFaceHost,
  { texture }: CubeRenderTargetHandle,
  write: CubeFaceWrite,
): void => {
  const { gl, tracker } = host;
  const cube = tracker.getTexture(texture);
  if (Option.isNone(cube)) {
    return;
  }
  copyFace(host, cube.value, write);
  if (write.isLast && texture.mipmaps) {
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, cube.value);
    gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
  }
  gl.bindTexture(gl.TEXTURE_CUBE_MAP, GL_NULL);
};
