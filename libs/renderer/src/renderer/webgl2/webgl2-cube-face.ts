import { NOTHING } from "@effect-three/numbers";
import { Option } from "effect";

import type { CubeRenderTargetHandle } from "#/renderer/contract.ts";
import type { CubeFaceWrite } from "#/renderer/scene-input/index.ts";

import { GL_NULL } from "./gl-null.ts";
import { resolveGlDepthAttachment } from "./textures/index.ts";
import type { GlCustomRenderTarget } from "./webgl2-fbo.ts";
import type { WebGl2ResourceTracker } from "./webgl2-resources.ts";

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
    NOTHING,
    NOTHING,
    NOTHING,
    NOTHING,
    width,
    height,
  );
  gl.bindFramebuffer(gl.FRAMEBUFFER, GL_NULL);
};

const blitDepth = (
  gl: WebGL2RenderingContext,
  drawn: GlCustomRenderTarget,
  place: Readonly<{ slot: number; side: number; cube: WebGLTexture }>,
): void => {
  const receiver = gl.createFramebuffer();
  const extent = [NOTHING, NOTHING, drawn.width, drawn.height] as const;
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, drawn.framebuffer);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, receiver);
  gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, place.slot, place.side, place.cube, NOTHING);
  gl.blitFramebuffer(...extent, ...extent, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, GL_NULL);
  gl.deleteFramebuffer(receiver);
};

const copyDepth = (
  { gl, tracker }: CubeFaceHost,
  { depthTexture }: CubeRenderTargetHandle,
  { source, face, level }: CubeFaceWrite,
): void => {
  const drawn = tracker.ensureRenderTarget(source);
  if (Option.isNone(depthTexture) || Option.isNone(drawn) || level > NOTHING) {
    return;
  }
  const cube = tracker.getTexture(depthTexture.value);
  if (Option.isSome(cube)) {
    const slot = resolveGlDepthAttachment(gl, depthTexture.value.format);
    const side = gl.TEXTURE_CUBE_MAP_POSITIVE_X + face;
    blitDepth(gl, drawn.value, { slot, side, cube: cube.value });
  }
};

const copyColor = (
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

export const writeGlCubeFace = (
  host: CubeFaceHost,
  target: CubeRenderTargetHandle,
  write: CubeFaceWrite,
): void => {
  copyColor(host, target, write);
  copyDepth(host, target, write);
};
