import {
  FIFTEEN,
  FOUR,
  FOURTEEN,
  NEG_ONE,
  ONE,
  THIRTEEN,
  TWO,
  ZERO,
} from "@effect-three/core/numbers";
import { mat3NormalMatrix, mat4Multiply, mat4ToFloat32 } from "@effect-three/math/math";
import { Option, Predicate } from "effect";

import type {
  CameraState,
  Mat4,
  MaterialDescriptor,
  MrtAttachmentSpec,
  TextureDescriptor,
} from "#/types.ts";

import { resolveAttachmentBlend, resolveMaterialBlend } from "./material-blend.ts";
import type { MaterialBlend } from "./material-blend.ts";
import { isMirrored } from "./scene-utils.ts";
import type { EnvironmentUniforms, PackedLights, SceneDrawItem } from "./scene-utils.ts";
import {
  resolveGlBlendEquation,
  resolveGlBlendFactor,
  resolveGlDepthFunc,
} from "./texture-formats.ts";
import type { DrawPrimitiveTopology } from "./vertex-layout.ts";
import type { GlDrawBuffersIndexedExt } from "./webgl2-acquire.ts";
import {
  dfgLutTexture,
  packLayerUniforms,
  packMapUniforms,
  packPlacement,
  packScreen,
} from "./webgpu-pack.ts";
import type { ScreenMeasure } from "./webgpu-pack.ts";

export { measureScreen } from "./webgpu-pack.ts";

export {
  bindGlUserTextures,
  bindGlUserUniforms,
  resolveGlRtReadFormat,
} from "./webgl2-tex-region.ts";
export { GL_NULL } from "./webgl2-textures.ts";

/** @hime5 effect-three.renderer.webgl2-state.dfg-unit */
const DFG_TEXTURE_UNIT = FIFTEEN;

/** @hime5 effect-three.renderer.webgl2-state.area-unit */
const AREA_TEXTURE_UNIT = THIRTEEN;

/** @hime5 effect-three.renderer.webgl2-state.environment-unit */
const ENVIRONMENT_TEXTURE_UNIT = FOURTEEN;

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
  readonly screen: ScreenMeasure;
  readonly center?: SceneDrawItem["center"];
}

const applySideState = (
  gl: WebGL2RenderingContext,
  side: MaterialDescriptor["side"],
  topology: DrawPrimitiveTopology,
): void => {
  if (topology !== "triangle-list" || side === "double") {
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

const glBlendArgs = (
  gl: WebGL2RenderingContext,
  { color, alpha }: MaterialBlend,
): Readonly<{
  equations: readonly [number, number];
  factors: readonly [number, number, number, number];
}> => {
  const [src, dst, equation = "add"] = color;
  const [srcAlpha, dstAlpha, equationAlpha = "add"] = alpha;
  return {
    equations: [resolveGlBlendEquation(gl, equation), resolveGlBlendEquation(gl, equationAlpha)],
    factors: [
      resolveGlBlendFactor(gl, src),
      resolveGlBlendFactor(gl, dst),
      resolveGlBlendFactor(gl, srcAlpha),
      resolveGlBlendFactor(gl, dstAlpha),
    ],
  };
};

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
  const blend = resolveMaterialBlend(material);
  if (Option.isNone(blend)) {
    gl.disable(gl.BLEND);
    return;
  }
  gl.enable(gl.BLEND);
  const { equations, factors } = glBlendArgs(gl, blend.value);
  gl.blendEquationSeparate(...equations);
  gl.blendFuncSeparate(...factors);
};

const applyWinding = (gl: WebGL2RenderingContext, item: SceneDrawItem): void => {
  if (isMirrored(item)) {
    gl.frontFace(gl.CW);
    return;
  }
  gl.frontFace(gl.CCW);
};

export const applyDrawGlState = (
  gl: WebGL2RenderingContext,
  item: SceneDrawItem,
  material = item.material,
): void => {
  applyWinding(gl, item);
  applyMaterialGlState(gl, material, item.topology);
};

const applySingleIndexedBlend = (
  gl: WebGL2RenderingContext,
  ext: GlDrawBuffersIndexedExt,
  spec: Readonly<{ idx: number; att: MrtAttachmentSpec; material: MaterialDescriptor }>,
): void => {
  const blend = resolveAttachmentBlend(spec.att, spec.material);
  if (Option.isNone(blend)) {
    ext.disableiOES(gl.BLEND, spec.idx);
    return;
  }
  ext.enableiOES(gl.BLEND, spec.idx);
  const { equations, factors } = glBlendArgs(gl, blend.value);
  ext.blendEquationSeparateiOES(spec.idx, ...equations);
  ext.blendFuncSeparateiOES(spec.idx, ...factors);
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

export const bindGlTransformUniforms = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  mats: Readonly<{
    modelMatrix: Mat4;
    viewProjMatrix: Mat4;
    material: MaterialDescriptor;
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
  withUniformLoc(gl, { program, name: "uDisplacement" }, (loc) => {
    gl.uniform2f(loc, mats.material.displacementScale, mats.material.displacementBias);
  });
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
  const mapped = packMapUniforms(material);
  for (const [slot, name] of [
    "uMapScales",
    "uMapLevels",
    "uVolume",
    "uAttenuation",
    "uDash",
  ].entries()) {
    withUniformLoc(gl, { program, name }, (loc) => {
      gl.uniform4fv(loc, mapped, slot * FOUR, FOUR);
    });
  }
  for (const [slot, name] of ["uSpecular", "uSheen", "uFilm", "uLobes"].entries()) {
    withUniformLoc(gl, { program, name }, (loc) => {
      gl.uniform4fv(loc, packed, slot * FOUR, FOUR);
    });
  }
};

/** @hime5 effect-three.renderer.webgl2-state.table-slot */
interface TableSlot {
  readonly name: string;
  readonly unit: number;
  readonly table: TextureDescriptor;
}

/** @hime5 effect-three.renderer.webgl2-state.table-resolver */
type TableResolver = (texture: TextureDescriptor) => Option.Option<WebGLTexture>;

const bindGlTable = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  { name, unit, resolveTexture, table }: TableSlot & Readonly<{ resolveTexture: TableResolver }>,
): void => {
  withUniformLoc(gl, { program, name }, (loc) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    const texture = resolveTexture(table);
    if (Option.isSome(texture)) {
      gl.bindTexture(gl.TEXTURE_2D, texture.value);
      gl.uniform1i(loc, unit);
    }
  });
};

export const bindGlTables = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  spec: Readonly<{
    areaTable: Option.Option<TextureDescriptor>;
    resolveTexture: TableResolver;
  }>,
): void => {
  const { areaTable, resolveTexture } = spec;
  const dfg = { name: "uDfgLut", unit: DFG_TEXTURE_UNIT, table: dfgLutTexture() };
  bindGlTable(gl, program, { ...dfg, resolveTexture });
  if (Option.isSome(areaTable)) {
    const area = { name: "uAreaTable", unit: AREA_TEXTURE_UNIT, table: areaTable.value };
    bindGlTable(gl, program, { ...area, resolveTexture });
  }
};

export const bindGlEnvironment = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  spec: Readonly<{
    environment: EnvironmentUniforms;
    resolveTexture: (raw: unknown) => Option.Option<WebGLTexture>;
  }>,
): void => {
  const { texture, params, rotation } = spec.environment;
  withUniformLoc(gl, { program, name: "uEnvMap" }, (loc) => {
    gl.activeTexture(gl.TEXTURE0 + ENVIRONMENT_TEXTURE_UNIT);
    const resolved = texture.pipe(Option.flatMap(spec.resolveTexture));
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, Option.getOrNull(resolved));
    gl.uniform1i(loc, ENVIRONMENT_TEXTURE_UNIT);
  });
  withUniformLoc(gl, { program, name: "uEnvironment" }, (loc) => {
    gl.uniform4fv(loc, params);
  });
  setUniformMat4(gl, program, { name: "uEnvRotation", matrix: rotation });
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
    material: spec.material,
    modelMatrix: spec.modelMatrix,
    viewProjMatrix: spec.viewProjMatrix,
    viewMatrix: spec.camera.viewMatrix,
    projMatrix: computeGlProj(spec.camera),
    cameraWorldMatrix: spec.camera.worldMatrix,
  });
  bindPbrScalarUniforms(gl, spec);
  bindLayerUniforms(gl, spec.program, spec.material);
  bindCameraAndColorUniforms(gl, spec);
  bindGlResolutionUniform(gl, spec.program, spec.screen);
  withUniformLoc(gl, { program: spec.program, name: "uPlacement" }, (loc) => {
    gl.uniform4fv(loc, packPlacement(spec.material, spec.center));
  });
  withUniformLoc(gl, { program: spec.program, name: "uScreen" }, (loc) => {
    gl.uniform4fv(loc, packScreen(spec.screen));
  });
};

export const bindGlShadowCameraUniforms = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  spec: Readonly<{
    material: MaterialDescriptor;
    modelMatrix: Mat4;
    camera: CameraState;
    width: number;
    height: number;
  }>,
): void => {
  bindGlTransformUniforms(gl, program, {
    material: spec.material,
    modelMatrix: spec.modelMatrix,
    viewProjMatrix: computeGlViewProj(spec.camera),
    viewMatrix: spec.camera.viewMatrix,
    projMatrix: computeGlProj(spec.camera),
    cameraWorldMatrix: spec.camera.worldMatrix,
  });
  setUniform3f(gl, program, {
    name: "uCameraPos",
    values: [spec.camera.position.x, spec.camera.position.y, spec.camera.position.zz],
  });
  setUniform1f(gl, program, { name: "uAlphaTest", value: spec.material.alphaTest });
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
  setUniform3f(gl, program, { name: "uLightCounts", values: lights.counts });
  for (const [name, values] of [
    ["uLights.lightPosType", lights.posType],
    ["uLights.lightColorInt", lights.colorInt],
    ["uLights.lightDirDecay", lights.dirDecay],
    ["uLights.lightSpotParams", lights.spotParams],
  ] as const) {
    withUniformLoc(gl, { program, name }, (loc) => {
      gl.uniform4fv(loc, values);
    });
  }
};

export const applyGlViewportRect = (
  gl: WebGL2RenderingContext,
  viewport: Option.Option<Readonly<{ x: number; y: number; width: number; height: number }>>,
  fallback: Readonly<{ width: number; height: number }>,
): void => {
  if (Option.isSome(viewport)) {
    const vp = viewport.value;
    const bottom = fallback.height - vp.height - vp.y;
    gl.viewport(vp.x, bottom, vp.width, vp.height);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(
      Math.max(ZERO, Math.trunc(vp.x)),
      Math.max(ZERO, Math.trunc(bottom)),
      Math.max(ONE, Math.trunc(vp.width)),
      Math.max(ONE, Math.trunc(vp.height)),
    );
    return;
  }
  gl.disable(gl.SCISSOR_TEST);
  gl.viewport(ZERO, ZERO, fallback.width, fallback.height);
};
