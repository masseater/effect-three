import { BYTE_MAX, NEG_ONE, ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { mat3NormalMatrix, mat4Multiply, mat4ToFloat32 } from "@effect-three/math/math";
import { Option, Predicate } from "effect";

import type { CameraState, Mat4, MaterialDescriptor, TextureDescriptor } from "#/types.ts";

import { float32ToRgbaBytes } from "./scene-utils.ts";
import type { PackedLights } from "./scene-utils.ts";

/** @hime5 effect-three.renderer.webgl2-state.white-pixel */
const WHITE_PIXEL = new Uint8Array([BYTE_MAX, BYTE_MAX, BYTE_MAX, BYTE_MAX]);

/** @hime5 effect-three.renderer.webgl2-state.gl-null */
export const GL_NULL = Option.getOrNull(Option.none());

/** @hime5 effect-three.renderer.webgl2-state.draw-uniforms */
interface GlDrawUniformInput {
  readonly program: WebGLProgram;
  readonly modelMatrix: Mat4;
  readonly viewProjMatrix: Mat4;
  readonly material: MaterialDescriptor;
  readonly camera: CameraState;
  readonly exposure: number;
  readonly hasAlbedoMap: number;
}

const applySideState = (gl: WebGL2RenderingContext, side: MaterialDescriptor["side"]): void => {
  if (side === "double") {
    gl.disable(gl.CULL_FACE);
    return;
  }
  gl.enable(gl.CULL_FACE);
  if (side === "back") {
    gl.cullFace(gl.FRONT);
    return;
  }
  gl.cullFace(gl.BACK);
};

const blendSpecFor = (
  gl: WebGL2RenderingContext,
  mode: MaterialDescriptor["blending"],
): readonly [number, number, number] => {
  if (mode === "additive") {
    return [gl.FUNC_ADD, gl.SRC_ALPHA, gl.ONE];
  }
  if (mode === "subtractive") {
    return [gl.FUNC_REVERSE_SUBTRACT, gl.SRC_ALPHA, gl.ONE];
  }
  if (mode === "multiply") {
    return [gl.FUNC_ADD, gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA];
  }
  return [gl.FUNC_ADD, gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA];
};

const applyDepthState = (gl: WebGL2RenderingContext, material: MaterialDescriptor): void => {
  if (material.depthTest) {
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
  } else {
    gl.disable(gl.DEPTH_TEST);
  }
  gl.depthMask(material.depthWrite);
};

export const applyMaterialGlState = (
  gl: WebGL2RenderingContext,
  material: MaterialDescriptor,
): void => {
  applyDepthState(gl, material);
  applySideState(gl, material.side);
  const opaqueNormal =
    material.blending === "normal" && !material.transparent && material.opacity >= ONE;
  if (material.blending === "none" || opaqueNormal) {
    gl.disable(gl.BLEND);
    return;
  }
  gl.enable(gl.BLEND);
  const [eq, srcFactor, dstFactor] = blendSpecFor(gl, material.blending);
  gl.blendEquation(eq);
  gl.blendFunc(srcFactor, dstFactor);
};

const withUniformLoc = (
  gl: WebGL2RenderingContext,
  target: Readonly<{ program: WebGLProgram; name: string }>,
  apply: (loc: WebGLUniformLocation) => void,
): void => {
  const loc = gl.getUniformLocation(target.program, target.name);
  if (Predicate.isNotNull(loc)) {
    apply(loc);
  }
};

const setUniform1f = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  spec: Readonly<{ name: string; value: number }>,
): void => {
  withUniformLoc(gl, { program, name: spec.name }, (loc) => {
    gl.uniform1f(loc, spec.value);
  });
};

const setUniform3f = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  spec: Readonly<{ name: string; values: readonly [number, number, number] }>,
): void => {
  withUniformLoc(gl, { program, name: spec.name }, (loc) => {
    gl.uniform3f(loc, spec.values[ZERO], spec.values[ONE], spec.values[TWO]);
  });
};

const setUniform4fv = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  spec: Readonly<{ name: string; values: Float32Array }>,
): void => {
  withUniformLoc(gl, { program, name: spec.name }, (loc) => {
    gl.uniform4fv(loc, spec.values);
  });
};

const bindTransformUniforms = (gl: WebGL2RenderingContext, spec: GlDrawUniformInput): void => {
  const modelLoc = gl.getUniformLocation(spec.program, "uModelMatrix");
  if (Predicate.isNotNull(modelLoc)) {
    gl.uniformMatrix4fv(modelLoc, false, mat4ToFloat32(spec.modelMatrix));
  }
  const vpLoc = gl.getUniformLocation(spec.program, "uViewProjMatrix");
  if (Predicate.isNotNull(vpLoc)) {
    gl.uniformMatrix4fv(vpLoc, false, mat4ToFloat32(spec.viewProjMatrix));
  }
  const normLoc = gl.getUniformLocation(spec.program, "uNormalMatrix");
  if (Predicate.isNotNull(normLoc)) {
    gl.uniformMatrix3fv(normLoc, false, new Float32Array(mat3NormalMatrix(spec.modelMatrix)));
  }
};

const bindPbrScalarUniforms = (gl: WebGL2RenderingContext, spec: GlDrawUniformInput): void => {
  const { material, program } = spec;
  setUniform1f(gl, program, { name: "uOpacity", value: material.opacity });
  setUniform1f(gl, program, { name: "uEmissiveIntensity", value: material.emissiveIntensity });
  setUniform1f(gl, program, { name: "uRoughness", value: material.roughness });
  setUniform1f(gl, program, { name: "uMetalness", value: material.metalness });
  setUniform1f(gl, program, { name: "uClearcoat", value: material.clearcoat });
  setUniform1f(gl, program, { name: "uClearcoatRoughness", value: material.clearcoatRoughness });
  setUniform1f(gl, program, { name: "uExposure", value: spec.exposure });
  setUniform1f(gl, program, { name: "uAlphaTest", value: material.alphaTest });
  setUniform1f(gl, program, { name: "uHasAlbedoMap", value: spec.hasAlbedoMap });
};

export const bindGlMaterialUniforms = (
  gl: WebGL2RenderingContext,
  spec: GlDrawUniformInput,
): void => {
  bindTransformUniforms(gl, spec);
  bindPbrScalarUniforms(gl, spec);
  const { material, program, camera } = spec;
  setUniform3f(gl, program, {
    name: "uBaseColor",
    values: [material.color.red, material.color.green, material.color.blue],
  });
  setUniform3f(gl, program, {
    name: "uEmissive",
    values: [material.emissive.red, material.emissive.green, material.emissive.blue],
  });
  setUniform3f(gl, program, {
    name: "uCameraPos",
    values: [camera.position.x, camera.position.y, camera.position.zz],
  });
  setUniform1f(gl, program, { name: "uNearPlane", value: camera.near });
  setUniform1f(gl, program, { name: "uFarPlane", value: camera.far });
  withUniformLoc(gl, { program, name: "uAlbedoMap" }, (loc) => {
    gl.uniform1i(loc, ZERO);
  });
};

const bindLightArrays = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  lights: PackedLights,
): void => {
  withUniformLoc(gl, { program, name: "uLightCount" }, (loc) => {
    gl.uniform1i(loc, lights.lightCount);
  });
  setUniform4fv(gl, program, { name: "uLightPosType", values: lights.posType });
  setUniform4fv(gl, program, { name: "uLightColorInt", values: lights.colorInt });
  setUniform4fv(gl, program, { name: "uLightDirDecay", values: lights.dirDecay });
  setUniform4fv(gl, program, { name: "uLightSpotParams", values: lights.spotParams });
};

export const bindGlLightUniforms = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  lights: PackedLights,
): void => {
  setUniform3f(gl, program, { name: "uAmbientColor", values: lights.ambient });
  setUniform3f(gl, program, { name: "uHemiSky", values: lights.hemiSky });
  setUniform3f(gl, program, { name: "uHemiGround", values: lights.hemiGround });
  setUniform3f(gl, program, { name: "uHemiDir", values: lights.hemiDir });
  setUniform1f(gl, program, { name: "uHasHemi", value: lights.hasHemi });
  bindLightArrays(gl, program, lights);
};

/** @hime5 effect-three.renderer.webgl2-state.clip-gpu-to-gl */
const CLIP_GPU_TO_GL: Mat4 = [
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
  TWO,
  ZERO,
  ZERO,
  ZERO,
  NEG_ONE,
  ONE,
];

export const computeGlViewProj = (camera: CameraState): Mat4 => {
  const vp = mat4Multiply(camera.projectionMatrix, camera.viewMatrix);
  if (camera.depthMode === "webgpu-zero-to-one") {
    return mat4Multiply(CLIP_GPU_TO_GL, vp);
  }
  return vp;
};

const glWrapMode = (gl: WebGL2RenderingContext, mode: TextureDescriptor["wrapS"]): number => {
  if (mode === "clamp-to-edge") {
    return gl.CLAMP_TO_EDGE;
  }
  if (mode === "mirrored-repeat") {
    return gl.MIRRORED_REPEAT;
  }
  return gl.REPEAT;
};

const glFilterMode = (gl: WebGL2RenderingContext, mode: TextureDescriptor["minFilter"]): number => {
  if (mode === "nearest") {
    return gl.NEAREST;
  }
  if (mode === "linear-mipmap-linear") {
    return gl.LINEAR_MIPMAP_LINEAR;
  }
  return gl.LINEAR;
};

const uploadTexPixels = (gl: WebGL2RenderingContext, desc: TextureDescriptor): void => {
  const width = Math.max(ONE, Math.trunc(desc.width));
  const height = Math.max(ONE, Math.trunc(desc.height));
  if (Option.isNone(desc.data)) {
    gl.texImage2D(
      gl.TEXTURE_2D,
      ZERO,
      gl.RGBA8,
      ONE,
      ONE,
      ZERO,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      WHITE_PIXEL,
    );
    return;
  }
  if (desc.format === "rgba32float") {
    gl.texImage2D(
      gl.TEXTURE_2D,
      ZERO,
      gl.RGBA32F,
      width,
      height,
      ZERO,
      gl.RGBA,
      gl.FLOAT,
      desc.data.value,
    );
    return;
  }
  gl.texImage2D(
    gl.TEXTURE_2D,
    ZERO,
    gl.RGBA8,
    width,
    height,
    ZERO,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    float32ToRgbaBytes(desc.data.value),
  );
};

const resolveGlFilters = (
  gl: WebGL2RenderingContext,
  desc: TextureDescriptor,
): readonly [number, number] => {
  if (desc.format === "rgba32float") {
    return [gl.NEAREST, gl.NEAREST];
  }
  let mag = glFilterMode(gl, desc.magFilter);
  if (mag === gl.LINEAR_MIPMAP_LINEAR) {
    mag = gl.LINEAR;
  }
  return [glFilterMode(gl, desc.minFilter), mag];
};

const configureTexParams = (gl: WebGL2RenderingContext, desc: TextureDescriptor): void => {
  const [min, mag] = resolveGlFilters(gl, desc);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, glWrapMode(gl, desc.wrapS));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, glWrapMode(gl, desc.wrapT));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mag);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
  if (desc.mipmaps && desc.format !== "rgba32float" && Option.isSome(desc.data)) {
    gl.generateMipmap(gl.TEXTURE_2D);
  }
};

export const uploadSingleGlTex = (
  gl: WebGL2RenderingContext,
  descriptor: TextureDescriptor,
): Option.Option<WebGLTexture> => {
  const tex = gl.createTexture();
  if (Predicate.isNull(tex)) {
    return Option.none();
  }
  gl.bindTexture(gl.TEXTURE_2D, tex);
  uploadTexPixels(gl, descriptor);
  configureTexParams(gl, descriptor);
  return Option.some(tex);
};

export const createWhiteGlTex = (gl: WebGL2RenderingContext): Option.Option<WebGLTexture> => {
  const tex = gl.createTexture();
  if (Predicate.isNull(tex)) {
    return Option.none();
  }
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(
    gl.TEXTURE_2D,
    ZERO,
    gl.RGBA8,
    ONE,
    ONE,
    ZERO,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    WHITE_PIXEL,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  return Option.some(tex);
};
