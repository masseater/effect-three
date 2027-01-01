import type { varRefNode } from "@effect-three/tsl/tsl";
import { Record as EffRecord } from "effect";

import type { HookStage, ShaderDialect } from "./material-tsl-hooks.ts";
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
  hemiSky: { type: "vec3", wgsl: "uMaterial.uHemiSky.xyz", glsl: "uHemiSky" },
  hemiGround: { type: "vec3", wgsl: "uMaterial.uHemiGround.xyz", glsl: "uHemiGround" },
  hemiDir: { type: "vec3", wgsl: "uMaterial.uHemiDir.xyz", glsl: "uHemiDir" },
  hasHemi: { type: "float", wgsl: "uMaterial.uHemiSky.w", glsl: "uHasHemi" },
  specular: { type: "vec4", wgsl: "uMaterial.uSpecular", glsl: "uSpecular" },
  sheen: { type: "vec4", wgsl: "uMaterial.uSheen", glsl: "uSheen" },
  film: { type: "vec4", wgsl: "uMaterial.uFilm", glsl: "uFilm" },
  lobes: { type: "vec4", wgsl: "uMaterial.uLobes", glsl: "uLobes" },
  environment: { type: "vec4", wgsl: "uMaterial.uEnvironment", glsl: "uEnvironment" },
  envRotation: { type: "mat4", wgsl: "uMaterial.uEnvRotation", glsl: "uEnvRotation" },
  frontFacing: { type: "bool", wgsl: "inFrag.isFront", glsl: "gl_FrontFacing" },
  lightCount: { type: "int", wgsl: "i32(uMaterial.uAmbientColor.w)", glsl: "uLightCount" },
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
