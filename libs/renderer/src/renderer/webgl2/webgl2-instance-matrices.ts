import { BOX_EDGES, MAT4_SIZE, NOTHING, STEP, VEC4_SIZE, WHOLE } from "@effect-three/numbers";

/** @hime5 effect-three.renderer.webgl2-alloc.mat4-stride */
const MAT4_BYTE_STRIDE = 64;

export const bindGlInstanceMatrices = (
  gl: WebGL2RenderingContext,
  instBuffer: WebGLBuffer,
  matrices: Float32Array,
): void => {
  gl.bindBuffer(gl.ARRAY_BUFFER, instBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, matrices, gl.DYNAMIC_DRAW);
  for (let col = 0; col < VEC4_SIZE; col += STEP) {
    const loc = BOX_EDGES + col;
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, VEC4_SIZE, gl.FLOAT, false, MAT4_BYTE_STRIDE, col * MAT4_SIZE);
    gl.vertexAttribDivisor(loc, WHOLE);
  }
};

export const unbindGlInstanceMatrices = (gl: WebGL2RenderingContext): void => {
  for (let col = 0; col < VEC4_SIZE; col += STEP) {
    const loc = BOX_EDGES + col;
    gl.vertexAttribDivisor(loc, NOTHING);
    gl.disableVertexAttribArray(loc);
  }
};
