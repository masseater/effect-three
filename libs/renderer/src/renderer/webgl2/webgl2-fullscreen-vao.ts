import { FLIPPED } from "@effect-three/numbers";
import { Option, Predicate } from "effect";

import { GL_NULL } from "./gl-null.ts";
import { bindAttribBuffer } from "./webgl2-alloc.ts";

/** @hime5 effect-three.renderer.webgl2-prog.overshoot */
const SCREEN_OVERSHOOT = 3;

/** @hime5 effect-three.renderer.webgl2-prog.fs-tri */
const FULLSCREEN_TRI_POSITIONS = new Float32Array([
  FLIPPED,
  FLIPPED,
  SCREEN_OVERSHOOT,
  FLIPPED,
  FLIPPED,
  SCREEN_OVERSHOOT,
]);

export const buildFullscreenVao = (
  gl: WebGL2RenderingContext,
): Option.Option<Readonly<{ vao: WebGLVertexArrayObject; buf: WebGLBuffer }>> => {
  const vao = gl.createVertexArray();
  const buf = gl.createBuffer();
  if (Predicate.isNull(vao) || Predicate.isNull(buf)) {
    return Option.none();
  }
  gl.bindVertexArray(vao);
  bindAttribBuffer(gl, { location: 0, size: 2, data: FULLSCREEN_TRI_POSITIONS, buffer: buf });
  gl.bindVertexArray(GL_NULL);
  return Option.some({ vao, buf });
};
