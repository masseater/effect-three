import { FIFTEEN, FOUR, NEG_ONE, ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { mat3NormalMatrix, mat4Multiply, mat4ToFloat32 } from "@effect-three/math/math";
import { Option, Predicate } from "effect";

import type { CameraState, Mat4, MaterialDescriptor, MrtAttachmentSpec } from "#/types.ts";

import type { PackedLights } from "./scene-utils.ts";
import type { ShadowPassEntry } from "./shadow-pass.ts";
import {
  resolveGlBlendEquation,
  resolveGlBlendFactor,
  resolveGlDepthFunc,
} from "./texture-formats.ts";
import type { DrawPrimitiveTopology } from "./vertex-layout.ts";
import type { GlDrawBuffersIndexedExt } from "./webgl2-acquire.ts";
import { dfgLutTexture, packLayerUniforms } from "./webgpu-pack.ts";

export { resolveGlDepthFunc } from "./texture-formats.ts";
export {
  bindGlUserTextures,
  bindGlUserUniforms,
  resolveGlRtReadFormat,
} from "./webgl2-tex-region.ts";
export { GL_NULL } from "./webgl2-textures.ts";

/** @hime5 effect-three.renderer.webgl2-state.dfg-unit */
const DFG_TEXTURE_UNIT = FIFTEEN;

/** @hime5 effect-three.renderer.webgl2-state.shadow-bias */
const DEFAULT_SHADOW_BIAS = 0.002;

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

/** @hime5 effect-three.renderer.webgl2-state.draw-uniforms */
interface GlDrawUniformInput {
  readonly program: WebGLProgram;
  readonly modelMatrix: Mat4;
  readonly viewProjMatrix: Mat4;
  readonly material: MaterialDescriptor;
  readonly camera: CameraState;
  readonly exposure: number;
  readonly hasAlbedoMap: number;
  readonly resolution?: readonly [number, number];
}

/** @hime5 effect-three.renderer.webgl2-state.active-shadow */
export interface ActiveGlShadow {
  readonly depthTexture: WebGLTexture;
  readonly lightShadowMatrix: Mat4;
  readonly compareFunc: number;
  readonly mapWidth: number;
  readonly mapHeight: number;
  readonly bias?: number;
}

const applySideState = (
  gl: WebGL2RenderingContext,
  side: MaterialDescriptor["side"],
  topology: DrawPrimitiveTopology,
): void => {
  if (topology === "line-list" || side === "double") {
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

const normalBlendSpec = (
  gl: WebGL2RenderingContext,
  premultiplied: boolean,
): readonly [number, number, number] => {
  if (premultiplied) {
    return [gl.FUNC_ADD, gl.ONE, gl.ONE_MINUS_SRC_ALPHA];
  }
  return [gl.FUNC_ADD, gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA];
};

const blendSpecFor = (
  gl: WebGL2RenderingContext,
  material: MaterialDescriptor,
): readonly [number, number, number] => {
  if (material.blending === "custom") {
    return [
      resolveGlBlendEquation(gl, material.blendEquation),
      resolveGlBlendFactor(gl, material.blendSrc),
      resolveGlBlendFactor(gl, material.blendDst),
    ];
  }
  if (material.blending === "additive") {
    return [gl.FUNC_ADD, gl.SRC_ALPHA, gl.ONE];
  }
  if (material.blending === "subtractive") {
    return [gl.FUNC_REVERSE_SUBTRACT, gl.SRC_ALPHA, gl.ONE];
  }
  if (material.blending === "multiply") {
    return [gl.FUNC_ADD, gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA];
  }
  return normalBlendSpec(gl, material.premultipliedAlpha);
};

const isMaterialBlendDisabled = (material: MaterialDescriptor): boolean =>
  material.blending === "none" ||
  (material.blending === "normal" && !material.transparent && material.opacity >= ONE);

const applyDepthAndOffsetState = (
  gl: WebGL2RenderingContext,
  material: MaterialDescriptor,
): void => {
  if (material.depthTest) {
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(resolveGlDepthFunc(gl, material.depthFunc));
  } else {
    gl.disable(gl.DEPTH_TEST);
  }
  gl.depthMask(material.depthWrite);
  if (material.polygonOffset) {
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(material.polygonOffsetFactor, material.polygonOffsetUnits);
  } else {
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }
};

export const applyMaterialGlState = (
  gl: WebGL2RenderingContext,
  material: MaterialDescriptor,
  topology: DrawPrimitiveTopology = "triangle-list",
): void => {
  applyDepthAndOffsetState(gl, material);
  applySideState(gl, material.side, topology);
  if (isMaterialBlendDisabled(material)) {
    gl.disable(gl.BLEND);
    return;
  }
  gl.enable(gl.BLEND);
  const [eq, srcFactor, dstFactor] = blendSpecFor(gl, material);
  gl.blendEquation(eq);
  gl.blendFunc(srcFactor, dstFactor);
};

const resolveIndexedBlendTriple = (
  gl: WebGL2RenderingContext,
  mode: Exclude<NonNullable<MrtAttachmentSpec["blendMode"]>, "none">,
  material: MaterialDescriptor,
): readonly [number, number, number] => {
  if (mode === "normal") {
    return [gl.FUNC_ADD, gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA];
  }
  return blendSpecFor(gl, material);
};

const applySingleIndexedBlend = (
  gl: WebGL2RenderingContext,
  ext: GlDrawBuffersIndexedExt,
  spec: Readonly<{ idx: number; att: MrtAttachmentSpec; material: MaterialDescriptor }>,
): void => {
  const mode = spec.att.blendMode ?? "material";
  if (mode === "none" || (mode === "material" && isMaterialBlendDisabled(spec.material))) {
    ext.disableiOES(gl.BLEND, spec.idx);
    return;
  }
  ext.enableiOES(gl.BLEND, spec.idx);
  const [eq, srcFactor, dstFactor] = resolveIndexedBlendTriple(gl, mode, spec.material);
  ext.blendEquationiOES(spec.idx, eq);
  ext.blendFunciOES(spec.idx, srcFactor, dstFactor);
};

export const applyMrtAttachmentBlendModes = (
  gl: WebGL2RenderingContext,
  extOpt: Option.Option<GlDrawBuffersIndexedExt>,
  spec: Readonly<{ material: MaterialDescriptor; attachments: readonly MrtAttachmentSpec[] }>,
): void => {
  if (Option.isNone(extOpt) || spec.attachments.length === ZERO) {
    return;
  }
  for (let idx = ZERO; idx < spec.attachments.length; idx += ONE) {
    const att = spec.attachments[idx];
    if (Predicate.isNotUndefined(att)) {
      applySingleIndexedBlend(gl, extOpt.value, { idx, att, material: spec.material });
    }
  }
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

const setUniformMat4 = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  spec: Readonly<{ name: string; matrix: Mat4 }>,
): void => {
  withUniformLoc(gl, { program, name: spec.name }, (loc) => {
    gl.uniformMatrix4fv(loc, false, mat4ToFloat32(spec.matrix));
  });
};

const computeGlProj = (camera: CameraState): Mat4 => {
  if (camera.depthMode === "webgpu-zero-to-one") {
    return mat4Multiply(CLIP_GPU_TO_GL, camera.projectionMatrix);
  }
  return camera.projectionMatrix;
};

export const computeGlViewProj = (camera: CameraState): Mat4 =>
  mat4Multiply(computeGlProj(camera), camera.viewMatrix);

export const toGlShadowMatrix = (entry: ShadowPassEntry): Mat4 => {
  if (entry.shadowCamera.depthMode === "webgpu-zero-to-one") {
    return mat4Multiply(CLIP_GPU_TO_GL, entry.lightShadowMatrix);
  }
  return entry.lightShadowMatrix;
};

export const bindGlTransformUniforms = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  mats: Readonly<{
    modelMatrix: Mat4;
    viewProjMatrix: Mat4;
    viewMatrix?: Mat4;
    projMatrix?: Mat4;
    cameraWorldMatrix?: Mat4;
  }>,
): void => {
  setUniformMat4(gl, program, { name: "uModelMatrix", matrix: mats.modelMatrix });
  setUniformMat4(gl, program, { name: "uViewProjMatrix", matrix: mats.viewProjMatrix });
  if (Predicate.isNotUndefined(mats.viewMatrix)) {
    setUniformMat4(gl, program, { name: "uViewMatrix", matrix: mats.viewMatrix });
  }
  if (Predicate.isNotUndefined(mats.projMatrix)) {
    setUniformMat4(gl, program, { name: "uProjMatrix", matrix: mats.projMatrix });
  }
  if (Predicate.isNotUndefined(mats.cameraWorldMatrix)) {
    setUniformMat4(gl, program, { name: "uCameraWorldMatrix", matrix: mats.cameraWorldMatrix });
  }
  withUniformLoc(gl, { program, name: "uNormalMatrix" }, (loc) => {
    gl.uniformMatrix3fv(loc, false, new Float32Array(mat3NormalMatrix(mats.modelMatrix)));
  });
};

export const bindGlResolutionUniform = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  dims: Readonly<{ width: number; height: number }>,
): void => {
  withUniformLoc(gl, { program, name: "uResolution" }, (loc) => {
    gl.uniform2f(loc, Math.max(ONE, dims.width), Math.max(ONE, dims.height));
  });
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

const bindLayerUniforms = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  material: MaterialDescriptor,
): void => {
  const packed = packLayerUniforms(material);
  for (const [slot, name] of ["uSpecular", "uSheen", "uFilm", "uLobes"].entries()) {
    withUniformLoc(gl, { program, name }, (loc) => {
      gl.uniform4fv(loc, packed, slot * FOUR, FOUR);
    });
  }
};

export const bindGlDfgLut = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  resolveTexture: (texture: ReturnType<typeof dfgLutTexture>) => Option.Option<WebGLTexture>,
): void => {
  withUniformLoc(gl, { program, name: "uDfgLut" }, (loc) => {
    gl.activeTexture(gl.TEXTURE0 + DFG_TEXTURE_UNIT);
    const texture = resolveTexture(dfgLutTexture());
    if (Option.isSome(texture)) {
      gl.bindTexture(gl.TEXTURE_2D, texture.value);
      gl.uniform1i(loc, DFG_TEXTURE_UNIT);
    }
  });
};

const bindCameraAndColorUniforms = (gl: WebGL2RenderingContext, spec: GlDrawUniformInput): void => {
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

export const bindGlMaterialUniforms = (
  gl: WebGL2RenderingContext,
  spec: GlDrawUniformInput,
): void => {
  bindGlTransformUniforms(gl, spec.program, {
    modelMatrix: spec.modelMatrix,
    viewProjMatrix: spec.viewProjMatrix,
    viewMatrix: spec.camera.viewMatrix,
    projMatrix: computeGlProj(spec.camera),
    cameraWorldMatrix: spec.camera.worldMatrix,
  });
  bindPbrScalarUniforms(gl, spec);
  bindLayerUniforms(gl, spec.program, spec.material);
  bindCameraAndColorUniforms(gl, spec);
  if (Predicate.isNotUndefined(spec.resolution)) {
    bindGlResolutionUniform(gl, spec.program, {
      width: spec.resolution[ZERO],
      height: spec.resolution[ONE],
    });
  }
};

export const bindGlShadowCameraUniforms = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  spec: Readonly<{
    modelMatrix: Mat4;
    lightMatrix: Mat4;
    camera: CameraState;
    width: number;
    height: number;
  }>,
): void => {
  bindGlTransformUniforms(gl, program, {
    modelMatrix: spec.modelMatrix,
    viewProjMatrix: spec.lightMatrix,
    viewMatrix: spec.camera.viewMatrix,
    projMatrix: computeGlProj(spec.camera),
    cameraWorldMatrix: spec.camera.worldMatrix,
  });
  setUniform3f(gl, program, {
    name: "uCameraPos",
    values: [spec.camera.position.x, spec.camera.position.y, spec.camera.position.zz],
  });
  setUniform1f(gl, program, { name: "uNearPlane", value: spec.camera.near });
  setUniform1f(gl, program, { name: "uFarPlane", value: spec.camera.far });
  bindGlResolutionUniform(gl, program, { width: spec.width, height: spec.height });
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
  withUniformLoc(gl, { program, name: "uLightCount" }, (loc) => {
    gl.uniform1i(loc, lights.lightCount);
  });
  for (const [name, values] of [
    ["uLightPosType", lights.posType],
    ["uLightColorInt", lights.colorInt],
    ["uLightDirDecay", lights.dirDecay],
    ["uLightSpotParams", lights.spotParams],
  ] as const) {
    withUniformLoc(gl, { program, name }, (loc) => {
      gl.uniform4fv(loc, values);
    });
  }
};

export const bindGlShadowUniforms = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  shadowOpt: Option.Option<ActiveGlShadow>,
): void => {
  if (Option.isNone(shadowOpt)) {
    return;
  }
  const shadow = shadowOpt.value;
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, shadow.depthTexture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, shadow.compareFunc);
  withUniformLoc(gl, { program, name: "uShadowMap" }, (loc) => {
    gl.uniform1i(loc, ONE);
  });
  setUniformMat4(gl, program, { name: "uLightShadowMatrix", matrix: shadow.lightShadowMatrix });
  setUniform1f(gl, program, { name: "uShadowBias", value: shadow.bias ?? DEFAULT_SHADOW_BIAS });
};

export const applyGlViewportRect = (
  gl: WebGL2RenderingContext,
  viewport: Option.Option<Readonly<{ x: number; y: number; width: number; height: number }>>,
  fallback: Readonly<{ width: number; height: number }>,
): void => {
  if (Option.isSome(viewport)) {
    const vp = viewport.value;
    gl.viewport(vp.x, vp.y, vp.width, vp.height);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(
      Math.max(ZERO, Math.trunc(vp.x)),
      Math.max(ZERO, Math.trunc(vp.y)),
      Math.max(ONE, Math.trunc(vp.width)),
      Math.max(ONE, Math.trunc(vp.height)),
    );
    return;
  }
  gl.disable(gl.SCISSOR_TEST);
  gl.viewport(ZERO, ZERO, fallback.width, fallback.height);
};
