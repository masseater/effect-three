import { Array as EffArray } from "effect";

import type { MaterialDescriptor } from "#/types.ts";

import type { ShaderDialect } from "./material-tsl-hooks.ts";

/** @hime5 effect-three.renderer.shading-dialect.value-type */
export type ShadingValueType = "float" | "vec2" | "vec3" | "vec4" | "mat3";

/** @hime5 effect-three.renderer.shading-dialect.inputs */
export interface ShadingInputs {
  readonly cameraPos: string;
  readonly cameraNear: string;
  readonly cameraFar: string;
  readonly viewMatrix: string;
  readonly projMatrix: string;
  readonly cameraWorldMatrix: string;
  readonly roughness: string;
  readonly metalness: string;
  readonly clearcoat: string;
  readonly clearcoatRoughness: string;
  readonly emissive: string;
  readonly ambient: string;
  readonly hemiSky: string;
  readonly hemiGround: string;
  readonly hemiDir: string;
  readonly hasHemi: string;
  readonly specular: string;
  readonly sheen: string;
  readonly film: string;
  readonly lobes: string;
  readonly frontFacing: string;
  readonly environment: string;
  readonly envRotation: string;
}

/** @hime5 effect-three.renderer.shading-dialect.function-spec */
export interface ShadingFunctionSpec {
  readonly name: string;
  readonly returns: ShadingValueType;
  readonly params: readonly (readonly [string, ShadingValueType])[];
  readonly body: readonly string[];
}

/** @hime5 effect-three.renderer.shading-dialect.emitter */
export interface ShadingEmitter {
  readonly dialect: ShaderDialect;
  readonly inputs: ShadingInputs;
  readonly vec2: string;
  readonly vec3: string;
  readonly vec4: string;
  readonly mat3: string;
  readonly inverseSqrt: string;
  readonly constant: (type: ShadingValueType, name: string, expr: string) => string;
  readonly mutable: (type: ShadingValueType, name: string, expr: string) => string;
  readonly define: (spec: ShadingFunctionSpec) => readonly string[];
  readonly select: (condition: string, whenTrue: string, whenFalse: string) => string;
  readonly dx: (expr: string) => string;
  readonly dy: (expr: string) => string;
  readonly dfg: (roughness: string, dotNv: string) => string;
  readonly envSample: (direction: string, lod: string) => string;
  readonly lightLoop: (maxLights: number, body: readonly string[]) => readonly string[];
}

/** @hime5 effect-three.renderer.shading-dialect.wgsl-types */
const WGSL_TYPES: Readonly<Record<ShadingValueType, string>> = {
  float: "f32",
  vec2: "vec2<f32>",
  vec3: "vec3<f32>",
  vec4: "vec4<f32>",
  mat3: "mat3x3<f32>",
};

/** @hime5 effect-three.renderer.shading-dialect.wgsl-inputs */
const WGSL_INPUTS: ShadingInputs = {
  cameraPos: "uMaterial.uCameraAndDepth.xyz",
  cameraNear: "uMaterial.uRenderParams.w",
  cameraFar: "uMaterial.uCameraAndDepth.w",
  viewMatrix: "uMaterial.uViewMatrix",
  projMatrix: "uMaterial.uProjMatrix",
  cameraWorldMatrix: "uMaterial.uCameraWorldMatrix",
  roughness: "uMaterial.uPbrParams.x",
  metalness: "uMaterial.uPbrParams.y",
  clearcoat: "uMaterial.uPbrParams.z",
  clearcoatRoughness: "uMaterial.uPbrParams.w",
  emissive: "uMaterial.uEmissive.xyz * uMaterial.uEmissive.w",
  ambient: "uMaterial.uAmbientColor.xyz",
  hemiSky: "uMaterial.uHemiSky.xyz",
  hemiGround: "uMaterial.uHemiGround.xyz",
  hemiDir: "uMaterial.uHemiDir.xyz",
  hasHemi: "uMaterial.uHemiSky.w",
  specular: "uMaterial.uSpecular",
  sheen: "uMaterial.uSheen",
  film: "uMaterial.uFilm",
  lobes: "uMaterial.uLobes",
  frontFacing: "inFrag.isFront",
  environment: "uMaterial.uEnvironment",
  envRotation: "uMaterial.uEnvRotation",
};

/** @hime5 effect-three.renderer.shading-dialect.glsl-inputs */
const GLSL_INPUTS: ShadingInputs = {
  cameraPos: "uCameraPos",
  cameraNear: "uNearPlane",
  cameraFar: "uFarPlane",
  viewMatrix: "uViewMatrix",
  projMatrix: "uProjMatrix",
  cameraWorldMatrix: "uCameraWorldMatrix",
  roughness: "uRoughness",
  metalness: "uMetalness",
  clearcoat: "uClearcoat",
  clearcoatRoughness: "uClearcoatRoughness",
  emissive: "uEmissive * uEmissiveIntensity",
  ambient: "uAmbientColor",
  hemiSky: "uHemiSky",
  hemiGround: "uHemiGround",
  hemiDir: "uHemiDir",
  hasHemi: "uHasHemi",
  specular: "uSpecular",
  sheen: "uSheen",
  film: "uFilm",
  lobes: "uLobes",
  frontFacing: "gl_FrontFacing",
  environment: "uEnvironment",
  envRotation: "uEnvRotation",
};

/** @hime5 effect-three.renderer.shading-dialect.wgsl */
const WGSL_EMITTER: ShadingEmitter = {
  dialect: "wgsl",
  inputs: WGSL_INPUTS,
  vec2: WGSL_TYPES.vec2,
  vec3: WGSL_TYPES.vec3,
  vec4: WGSL_TYPES.vec4,
  mat3: WGSL_TYPES.mat3,
  inverseSqrt: "inverseSqrt",
  constant: (type, name, expr) => `  let ${name}: ${WGSL_TYPES[type]} = ${expr};`,
  mutable: (type, name, expr) => `  var ${name}: ${WGSL_TYPES[type]} = ${expr};`,
  define: (spec) => [
    `fn ${spec.name}(${EffArray.join(
      EffArray.map(
        ([name, type]: ShadingFunctionSpec["params"][number]) => `${name}: ${WGSL_TYPES[type]}`,
      )(spec.params),
      ", ",
    )}) -> ${WGSL_TYPES[spec.returns]} {`,
    ...spec.body,
    "}",
  ],
  select: (condition, whenTrue, whenFalse) => `select(${whenFalse}, ${whenTrue}, ${condition})`,
  dx: (expr) => `dpdx(${expr})`,
  dy: (expr) => `(-dpdy(${expr}))`,
  dfg: (roughness, dotNv) =>
    `textureSampleLevel(uDfgLut, uDfgSampler, vec2<f32>(${roughness}, ${dotNv}), 0.0).xy`,
  envSample: (direction, lod) =>
    `textureSampleLevel(uEnvMap, uEnvSampler, ${direction}, ${lod}).xyz`,
  lightLoop: (maxLights, body) => [
    `  let lightCount = min(u32(uMaterial.uAmbientColor.w), ${String(maxLights)}u);`,
    "  for (var idx: u32 = 0u; idx < lightCount; idx = idx + 1u) {",
    "    let posType = uLights.lightPosType[idx];",
    "    let colorInt = uLights.lightColorInt[idx];",
    "    let dirDecay = uLights.lightDirDecay[idx];",
    "    let spotParams = uLights.lightSpotParams[idx];",
    ...body,
    "  }",
  ],
};

/** @hime5 effect-three.renderer.shading-dialect.glsl */
const GLSL_EMITTER: ShadingEmitter = {
  dialect: "glsl",
  inputs: GLSL_INPUTS,
  vec2: "vec2",
  vec3: "vec3",
  vec4: "vec4",
  mat3: "mat3",
  inverseSqrt: "inversesqrt",
  constant: (type, name, expr) => `  ${type} ${name} = ${expr};`,
  mutable: (type, name, expr) => `  ${type} ${name} = ${expr};`,
  define: (spec) => [
    `${spec.returns} ${spec.name}(${EffArray.join(
      EffArray.map(([name, type]: ShadingFunctionSpec["params"][number]) => `${type} ${name}`)(
        spec.params,
      ),
      ", ",
    )}) {`,
    ...spec.body,
    "}",
  ],
  select: (condition, whenTrue, whenFalse) => `((${condition}) ? (${whenTrue}) : (${whenFalse}))`,
  dx: (expr) => `dFdx(${expr})`,
  dy: (expr) => `dFdy(${expr})`,
  dfg: (roughness, dotNv) => `textureLod(uDfgLut, vec2(${roughness}, ${dotNv}), 0.0).rg`,
  envSample: (direction, lod) => `textureLod(uEnvMap, ${direction}, ${lod}).rgb`,
  lightLoop: (maxLights, body) => [
    `  for (int idx = 0; idx < ${String(maxLights)}; idx++) {`,
    "    if (idx >= uLightCount) { break; }",
    "    vec4 posType = uLightPosType[idx];",
    "    vec4 colorInt = uLightColorInt[idx];",
    "    vec4 dirDecay = uLightDirDecay[idx];",
    "    vec4 spotParams = uLightSpotParams[idx];",
    ...body,
    "  }",
  ],
};

export const shadingEmitter = (dialect: ShaderDialect): ShadingEmitter => {
  if (dialect === "wgsl") {
    return WGSL_EMITTER;
  }
  return GLSL_EMITTER;
};

const faceSignExpr = (emit: ShadingEmitter, side: MaterialDescriptor["side"]): string => {
  if (side === "back") {
    return "-1.0";
  }
  if (side === "double") {
    return emit.select(emit.inputs.frontFacing, "1.0", "-1.0");
  }
  return "1.0";
};

export const surfaceNormalLines = (
  material: MaterialDescriptor,
  dialect: ShaderDialect,
): readonly string[] => {
  const emit = shadingEmitter(dialect);
  if (material.flatShading) {
    return [
      emit.constant(
        "vec3",
        "geomNormal",
        `normalize(cross(${emit.dx("vWorldPos")}, ${emit.dy("vWorldPos")}))`,
      ),
      emit.constant("vec3", "faceNormal", "geomNormal"),
      emit.constant("float", "faceSign", "1.0"),
    ];
  }
  return [
    emit.constant("float", "faceSign", faceSignExpr(emit, material.side)),
    emit.constant("vec3", "geomNormal", "normalize(vNormal)"),
    emit.constant("vec3", "faceNormal", "geomNormal * faceSign"),
  ];
};
