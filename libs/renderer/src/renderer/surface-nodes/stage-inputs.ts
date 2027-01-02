import type { varRefNode } from "@effect-three/tsl/tsl";
import { Record as EffRecord } from "effect";

import type { HookStage, ShaderDialect } from "#/renderer/material-hooks/index.ts";

import { hasShaderIdent } from "./material-tsl-light-bindings.ts";

/** @hime5 effect-three.renderer.stage-inputs.spec */
interface StageInputSpec {
  readonly type: Parameters<typeof varRefNode>[0];
  readonly wgsl: string;
  readonly glsl: string;
}

/** @hime5 effect-three.renderer.stage-inputs.surface */
export const SURFACE_INPUTS = {
  baseColor: { type: "vec3", wgsl: "uMaterial.uBaseColor.xyz", glsl: "uBaseColor" },
  opacity: { type: "float", wgsl: "uMaterial.uBaseColor.w", glsl: "uOpacity" },
  alphaTest: { type: "float", wgsl: "uMaterial.uRenderParams.y", glsl: "uAlphaTest" },
  hasAlbedoMap: { type: "float", wgsl: "uMaterial.uRenderParams.z", glsl: "uHasAlbedoMap" },
  exposure: { type: "float", wgsl: "uMaterial.uRenderParams.x", glsl: "uExposure" },
  roughness: { type: "float", wgsl: "uMaterial.uPbrParams.x", glsl: "uRoughness" },
  metalness: { type: "float", wgsl: "uMaterial.uPbrParams.y", glsl: "uMetalness" },
  clearcoat: { type: "float", wgsl: "uMaterial.uPbrParams.z", glsl: "uClearcoat" },
  clearcoatRoughness: {
    type: "float",
    wgsl: "uMaterial.uPbrParams.w",
    glsl: "uClearcoatRoughness",
  },
  emissive: {
    type: "vec3",
    wgsl: "uMaterial.uEmissive.xyz * uMaterial.uEmissive.w",
    glsl: "uEmissive * uEmissiveIntensity",
  },
  ambient: { type: "vec3", wgsl: "uMaterial.uAmbientColor.xyz", glsl: "uAmbientColor" },
  specular: { type: "vec3", wgsl: "uMaterial.uSpecular.xyz", glsl: "uSpecular.xyz" },
  shininess: { type: "float", wgsl: "uMaterial.uSpecular.w", glsl: "uSpecular.w" },
  specularColor: { type: "vec3", wgsl: "uMaterial.uSpecular.xyz", glsl: "uSpecular.xyz" },
  specularIntensity: { type: "float", wgsl: "uMaterial.uSpecular.w", glsl: "uSpecular.w" },
  sheen: { type: "vec3", wgsl: "uMaterial.uSheen.xyz", glsl: "uSheen.xyz" },
  sheenRoughness: { type: "float", wgsl: "uMaterial.uSheen.w", glsl: "uSheen.w" },
  iridescence: { type: "float", wgsl: "uMaterial.uFilm.x", glsl: "uFilm.x" },
  iridescenceIor: { type: "float", wgsl: "uMaterial.uFilm.y", glsl: "uFilm.y" },
  iridescenceThickness: { type: "float", wgsl: "uMaterial.uFilm.z", glsl: "uFilm.z" },
  ior: { type: "float", wgsl: "uMaterial.uFilm.w", glsl: "uFilm.w" },
  diffuseRoughness: { type: "float", wgsl: "uMaterial.uLobes.x", glsl: "uLobes.x" },
  retroreflectivity: { type: "float", wgsl: "uMaterial.uLobes.y", glsl: "uLobes.y" },
  anisotropy: { type: "vec2", wgsl: "uMaterial.uLobes.zw", glsl: "uLobes.zw" },
  normalScale: { type: "vec2", wgsl: "uMaterial.uMapScales.xy", glsl: "uMapScales.xy" },
  clearcoatNormalScale: { type: "vec2", wgsl: "uMaterial.uMapScales.zw", glsl: "uMapScales.zw" },
  aoMapIntensity: { type: "float", wgsl: "uMaterial.uMapLevels.x", glsl: "uMapLevels.x" },
  lightMapIntensity: { type: "float", wgsl: "uMaterial.uMapLevels.y", glsl: "uMapLevels.y" },
  bumpScale: { type: "float", wgsl: "uMaterial.uMapLevels.z", glsl: "uMapLevels.z" },
  iridescenceThicknessMinimum: {
    type: "float",
    wgsl: "uMaterial.uMapLevels.w",
    glsl: "uMapLevels.w",
  },
  transmission: { type: "float", wgsl: "uMaterial.uVolume.x", glsl: "uVolume.x" },
  thickness: { type: "float", wgsl: "uMaterial.uVolume.y", glsl: "uVolume.y" },
  attenuationDistance: { type: "float", wgsl: "uMaterial.uVolume.z", glsl: "uVolume.z" },
  dispersion: { type: "float", wgsl: "uMaterial.uVolume.w", glsl: "uVolume.w" },
  attenuationColor: { type: "vec3", wgsl: "uMaterial.uAttenuation.xyz", glsl: "uAttenuation.xyz" },
  refractionRatio: { type: "float", wgsl: "uMaterial.uAttenuation.w", glsl: "uAttenuation.w" },
  dashSize: { type: "float", wgsl: "uMaterial.uDash.x", glsl: "uDash.x" },
  gapSize: { type: "float", wgsl: "uMaterial.uDash.y", glsl: "uDash.y" },
  dashOffset: { type: "float", wgsl: "uMaterial.uDash.z", glsl: "uDash.z" },
  dashScale: { type: "float", wgsl: "uMaterial.uDash.w", glsl: "uDash.w" },
  environment: { type: "vec4", wgsl: "uMaterial.uEnvironment", glsl: "uEnvironment" },
  envRotation: { type: "mat4", wgsl: "uMaterial.uEnvRotation", glsl: "uEnvRotation" },
  frontFacing: { type: "bool", wgsl: "inFrag.isFront", glsl: "gl_FrontFacing" },
  directCount: { type: "int", wgsl: "i32(uMaterial.uLightCounts.x)", glsl: "int(uLightCounts.x)" },
  areaCount: { type: "int", wgsl: "i32(uMaterial.uLightCounts.y)", glsl: "int(uLightCounts.y)" },
  skyCount: { type: "int", wgsl: "i32(uMaterial.uLightCounts.z)", glsl: "int(uLightCounts.z)" },
  model: { type: "mat4", wgsl: "uDraw.uModelMatrix", glsl: "uModelMatrix" },
  normalMatrix: { type: "mat3", wgsl: "uDraw.uNormalMatrix", glsl: "uNormalMatrix" },
  worldPosition: { type: "vec3", wgsl: "vWorldPos", glsl: "vWorldPos" },
  worldNormal: { type: "vec3", wgsl: "vNormal", glsl: "vNormal" },
  localPosition: { type: "vec3", wgsl: "vLocalPos", glsl: "vLocalPos" },
  mapUv: { type: "vec2", wgsl: "vUv", glsl: "vUv" },
  cameraPosition: { type: "vec3", wgsl: "uMaterial.uCameraAndDepth.xyz", glsl: "uCameraPos" },
  near: { type: "float", wgsl: "uMaterial.uRenderParams.w", glsl: "uNearPlane" },
  far: { type: "float", wgsl: "uMaterial.uCameraAndDepth.w", glsl: "uFarPlane" },
  view: { type: "mat4", wgsl: "uMaterial.uViewMatrix", glsl: "uViewMatrix" },
  projection: { type: "mat4", wgsl: "uMaterial.uProjMatrix", glsl: "uProjMatrix" },
  cameraWorld: {
    type: "mat4",
    wgsl: "uMaterial.uCameraWorldMatrix",
    glsl: "uCameraWorldMatrix",
  },
  resolution: { type: "vec2", wgsl: "uMaterial.uResolution.xy", glsl: "uResolution" },
  fragCoord: {
    type: "vec4",
    wgsl: "fragCoord",
    glsl: "vec4(gl_FragCoord.x, uResolution.y - gl_FragCoord.y, gl_FragCoord.zw)",
  },
  firstLight: {
    type: "vec3",
    wgsl: "uLights.lightPosType[0].xyz",
    glsl: "uLights.lightPosType[0].xyz",
  },
} as const satisfies Readonly<Record<string, StageInputSpec>>;

/** @hime5 effect-three.renderer.stage-inputs.vertex */
export const VERTEX_INPUTS = {
  position: { type: "vec3", wgsl: "inVert.aPosition", glsl: "aPosition" },
  normal: { type: "vec3", wgsl: "inVert.aNormal", glsl: "aNormal" },
  mapUv: { type: "vec2", wgsl: "inVert.aUv", glsl: "aUv" },
  vertexIndex: { type: "uint", wgsl: "inVert.vertexIndex", glsl: "uint(gl_VertexID)" },
  instanceIndex: { type: "uint", wgsl: "inVert.instanceIndex", glsl: "uint(gl_InstanceID)" },
  instance0: { type: "vec4", wgsl: "inVert.aInstMat0", glsl: "aInstMat0" },
  instance1: { type: "vec4", wgsl: "inVert.aInstMat1", glsl: "aInstMat1" },
  instance2: { type: "vec4", wgsl: "inVert.aInstMat2", glsl: "aInstMat2" },
  instance3: { type: "vec4", wgsl: "inVert.aInstMat3", glsl: "aInstMat3" },
  model: { type: "mat4", wgsl: "uDraw.uModelMatrix", glsl: "uModelMatrix" },
  normalMatrix: { type: "mat3", wgsl: "uDraw.uNormalMatrix", glsl: "uNormalMatrix" },
  viewProjection: { type: "mat4", wgsl: "uDraw.uViewProjMatrix", glsl: "uViewProjMatrix" },
  cameraPosition: { type: "vec3", wgsl: "uDraw.uCameraPos.xyz", glsl: "uCameraPos" },
  view: { type: "mat4", wgsl: "uDraw.uViewMatrix", glsl: "uViewMatrix" },
  projection: { type: "mat4", wgsl: "uDraw.uProjMatrix", glsl: "uProjMatrix" },
  cameraWorld: { type: "mat4", wgsl: "uDraw.uCameraWorldMatrix", glsl: "uCameraWorldMatrix" },
  displacement: { type: "vec2", wgsl: "uDraw.uDisplacement.xy", glsl: "uDisplacement" },
  rotation: { type: "float", wgsl: "uDraw.uPlacement.x", glsl: "uPlacement.x" },
  pointSize: { type: "float", wgsl: "uDraw.uPlacement.y", glsl: "uPlacement.y" },
  center: { type: "vec2", wgsl: "uDraw.uPlacement.zw", glsl: "uPlacement.zw" },
  viewport: { type: "vec2", wgsl: "uDraw.uScreen.xy", glsl: "uScreen.xy" },
  pixelRatio: { type: "float", wgsl: "uDraw.uScreen.z", glsl: "uScreen.z" },
  pointReach: { type: "float", wgsl: "uDraw.uScreen.w", glsl: "uScreen.w" },
} as const satisfies Readonly<Record<string, StageInputSpec>>;

/** @hime5 effect-three.renderer.stage-inputs.by-stage */
const STAGE_INPUTS: Readonly<Record<HookStage, Readonly<Record<string, StageInputSpec>>>> = {
  vertex: VERTEX_INPUTS,
  fragment: SURFACE_INPUTS,
};

export const inputIdent = (name: string): string => `in_${name}`;

export const stageInputLines = (
  stage: HookStage,
  dialect: ShaderDialect,
  corpus: string,
): readonly string[] => {
  const lines: string[] = [];
  for (const [name, spec] of EffRecord.toEntries(STAGE_INPUTS[stage])) {
    const ident = inputIdent(name);
    if (hasShaderIdent(corpus, ident)) {
      lines.push(
        {
          wgsl: `  let ${ident} = ${spec.wgsl};`,
          glsl: `  ${spec.type} ${ident} = ${spec.glsl};`,
        }[dialect],
      );
    }
  }
  return lines;
};
