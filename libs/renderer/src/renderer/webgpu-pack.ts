import {
  EIGHT,
  FIVE,
  FOUR,
  HALF,
  ONE,
  SEVEN,
  SIX,
  SIXTEEN,
  THREE,
  TWELVE,
  TWO,
  ZERO,
} from "@effect-three/core/numbers";
import { mat3NormalMatrix, mat4Multiply } from "@effect-three/math/math";

import type { CameraState, Mat4, MaterialDescriptor } from "#/types.ts";

import type { ExtractedGeometry, PackedLights } from "./scene-utils.ts";

/** @hime5 effect-three.renderer.webgpu-pack.map-mode-read */
export const GPU_MAP_MODE_READ = 1;

/** @hime5 effect-three.renderer.webgpu-pack.buf-map-read */
export const GPU_BUF_MAP_READ = 1;

/** @hime5 effect-three.renderer.webgpu-pack.buf-copy-dst */
export const GPU_BUF_COPY_DST = 8;

/** @hime5 effect-three.renderer.webgpu-pack.buf-index */
export const GPU_BUF_INDEX = 16;

/** @hime5 effect-three.renderer.webgpu-pack.buf-vertex */
export const GPU_BUF_VERTEX = 32;

/** @hime5 effect-three.renderer.webgpu-pack.buf-uniform */
export const GPU_BUF_UNIFORM = 64;

/** @hime5 effect-three.renderer.webgpu-pack.tex-copy-src */
export const GPU_TEX_COPY_SRC = 1;

/** @hime5 effect-three.renderer.webgpu-pack.tex-copy-dst */
export const GPU_TEX_COPY_DST = 2;

/** @hime5 effect-three.renderer.webgpu-pack.tex-binding */
export const GPU_TEX_BINDING = 4;

/** @hime5 effect-three.renderer.webgpu-pack.tex-render */
export const GPU_TEX_RENDER_ATTACHMENT = 16;

/** @hime5 effect-three.renderer.webgpu-pack.row-align */
const GPU_COPY_ROW_ALIGN = 256;

/** @hime5 effect-three.renderer.webgpu-pack.vert-stride */
export const GPU_VERTEX_STRIDE_BYTES = 32;

/** @hime5 effect-three.renderer.webgpu-pack.norm-offset */
export const GPU_NORMAL_OFFSET_BYTES = 12;

/** @hime5 effect-three.renderer.webgpu-pack.uv-offset */
export const GPU_UV_OFFSET_BYTES = 24;

/** @hime5 effect-three.renderer.webgpu-pack.draw-floats */
const DRAW_UNIFORM_FLOATS = 48;

/** @hime5 effect-three.renderer.webgpu-pack.mat-floats */
const MATERIAL_UNIFORM_FLOATS = 36;

/** @hime5 effect-three.renderer.webgpu-pack.light-floats */
const LIGHT_UNIFORM_FLOATS = 64;

/** @hime5 effect-three.renderer.webgpu-pack.off-32 */
const OFF_32 = 32;

/** @hime5 effect-three.renderer.webgpu-pack.off-36 */
const OFF_36 = 36;

/** @hime5 effect-three.renderer.webgpu-pack.off-40 */
const OFF_40 = 40;

/** @hime5 effect-three.renderer.webgpu-pack.off-44 */
const OFF_44 = 44;

/** @hime5 effect-three.renderer.webgpu-pack.off-48 */
const OFF_48 = 48;

/** @hime5 effect-three.renderer.webgpu-pack.off-20 */
const OFF_20 = 20;

/** @hime5 effect-three.renderer.webgpu-pack.off-24 */
const OFF_24 = 24;

/** @hime5 effect-three.renderer.webgpu-pack.off-28 */
const OFF_28 = 28;

/** @hime5 effect-three.renderer.webgpu-pack.mat-uniform-spec */
interface MaterialUniformPackSpec {
  readonly material: MaterialDescriptor;
  readonly camera: CameraState;
  readonly lights: PackedLights;
  readonly exposure: number;
  readonly hasAlbedoMap: number;
}

export const alignBytesPerRow = (width: number): number =>
  Math.ceil((width * FOUR) / GPU_COPY_ROW_ALIGN) * GPU_COPY_ROW_ALIGN;

export const alignBufferSize = (bytes: number): number =>
  Math.max(FOUR, Math.ceil(bytes / FOUR) * FOUR);

const writeInterleavedVertex = (data: ExtractedGeometry, out: Float32Array, idx: number): void => {
  const pOff = idx * THREE;
  const uOff = idx * TWO;
  out.set(
    [
      data.positions[pOff] ?? ZERO,
      data.positions[pOff + ONE] ?? ZERO,
      data.positions[pOff + TWO] ?? ZERO,
      data.normals[pOff] ?? ZERO,
      data.normals[pOff + ONE] ?? ZERO,
      data.normals[pOff + TWO] ?? ONE,
      data.uvs[uOff] ?? ZERO,
      data.uvs[uOff + ONE] ?? ZERO,
    ],
    idx * EIGHT,
  );
};

export const interleaveVertexData = (data: ExtractedGeometry): Float32Array => {
  const out = new Float32Array(data.vertexCount * EIGHT);
  for (let idx = ZERO; idx < data.vertexCount; idx += ONE) {
    writeInterleavedVertex(data, out, idx);
  }
  return out;
};

export const packDrawUniforms = (
  modelMatrix: Mat4,
  viewProjMatrix: Mat4,
  camera: CameraState,
): Float32Array => {
  const out = new Float32Array(DRAW_UNIFORM_FLOATS);
  const norm = mat3NormalMatrix(modelMatrix);
  out.set(modelMatrix, ZERO);
  out.set(viewProjMatrix, SIXTEEN);
  out.set([norm[ZERO], norm[ONE], norm[TWO], ZERO], OFF_32);
  out.set([norm[THREE], norm[FOUR], norm[FIVE], ZERO], OFF_36);
  out.set([norm[SIX], norm[SEVEN], norm[EIGHT], ZERO], OFF_40);
  out.set([camera.position.x, camera.position.y, camera.position.zz, ZERO], OFF_44);
  return out;
};

const packLightEnvUniforms = (out: Float32Array, lights: PackedLights): void => {
  out.set(
    [lights.ambient[ZERO], lights.ambient[ONE], lights.ambient[TWO], lights.lightCount],
    OFF_20,
  );
  out.set([lights.hemiSky[ZERO], lights.hemiSky[ONE], lights.hemiSky[TWO], lights.hasHemi], OFF_24);
  out.set([lights.hemiGround[ZERO], lights.hemiGround[ONE], lights.hemiGround[TWO], ZERO], OFF_28);
  out.set([lights.hemiDir[ZERO], lights.hemiDir[ONE], lights.hemiDir[TWO], ZERO], OFF_32);
};

export const packMaterialUniforms = (spec: MaterialUniformPackSpec): Float32Array => {
  const { material, camera, lights } = spec;
  const out = new Float32Array(MATERIAL_UNIFORM_FLOATS);
  out.set([material.color.red, material.color.green, material.color.blue, material.opacity], ZERO);
  out.set(
    [
      material.emissive.red,
      material.emissive.green,
      material.emissive.blue,
      material.emissiveIntensity,
    ],
    FOUR,
  );
  out.set(
    [material.roughness, material.metalness, material.clearcoat, material.clearcoatRoughness],
    EIGHT,
  );
  out.set([spec.exposure, material.alphaTest, spec.hasAlbedoMap, camera.near], TWELVE);
  out.set([camera.position.x, camera.position.y, camera.position.zz, camera.far], SIXTEEN);
  packLightEnvUniforms(out, lights);
  return out;
};

export const packLightUniforms = (lights: PackedLights): Float32Array => {
  const out = new Float32Array(LIGHT_UNIFORM_FLOATS);
  out.set(lights.posType, ZERO);
  out.set(lights.colorInt, SIXTEEN);
  out.set(lights.dirDecay, OFF_32);
  out.set(lights.spotParams, OFF_48);
  return out;
};

/** @hime5 effect-three.renderer.webgpu-pack.clip-gl-to-gpu */
const CLIP_GL_TO_GPU: Mat4 = [
  ONE,
  ZERO,
  ZERO,
  ZERO,
  ZERO,
  ONE,
  ZERO,
  ZERO,
  ZERO,
  ZERO,
  HALF,
  ZERO,
  ZERO,
  ZERO,
  HALF,
  ONE,
];

export const computeGpuViewProj = (camera: CameraState): Mat4 => {
  const vp = mat4Multiply(camera.projectionMatrix, camera.viewMatrix);
  if (camera.depthMode === "webgl-neg-one-to-one") {
    return mat4Multiply(CLIP_GL_TO_GPU, vp);
  }
  return vp;
};
