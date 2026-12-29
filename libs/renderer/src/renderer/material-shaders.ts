import { ONE } from "@effect-three/core/numbers";
import { Array as EffArray, Number as EffNumber, Option, String as EffString } from "effect";

import type { MaterialDescriptor, MaterialKind, ToneMappingKind } from "#/types.ts";

import {
  GLSL_PBR_HELPERS,
  WGSL_PBR_HELPERS,
  emitGlslToneAndSrgbChunk,
  emitWgslToneAndSrgbChunk,
} from "./material-shader-chunks.ts";
import { MAX_SCENE_LIGHTS } from "./scene-utils.ts";

/** @hime5 effect-three.renderer.material-shaders.max-lights */
export const MAX_MATERIAL_LIGHTS = MAX_SCENE_LIGHTS;

/** @hime5 effect-three.renderer.material-shaders.spec */
export interface MaterialShaderSpec {
  readonly material: MaterialDescriptor;
  readonly toneMapping?: ToneMappingKind;
  readonly maxLights?: number;
}

/** @hime5 effect-three.renderer.material-shaders.compiled */
export interface CompiledMaterialShaders {
  readonly vertexWgsl: string;
  readonly fragmentWgsl: string;
  readonly vertexGlsl: string;
  readonly fragmentGlsl: string;
}

/** @hime5 effect-three.renderer.material-shaders.dialect */
type ShaderDialect = "wgsl" | "glsl";

/** @hime5 effect-three.renderer.material-shaders.stage-tag */
type HookStage = "vertex" | "fragment";

const resolveInlineHookLine = (src: string, stage: HookStage): string => {
  if (EffString.includes(";")(src)) {
    return `  ${src}`;
  }
  if (stage === "vertex") {
    return `  worldPos = ${src};`;
  }
  return `  litColor = ${src};`;
};

const resolveFullOverride = (
  src: string,
  dialect: ShaderDialect,
): Option.Option<Option.Option<string>> => {
  if (EffString.includes("@vertex")(src) || EffString.includes("@fragment")(src)) {
    if (dialect === "wgsl") {
      return Option.some(Option.some(src));
    }
    return Option.some(Option.none());
  }
  if (EffString.includes("#version")(src)) {
    if (dialect === "glsl") {
      return Option.some(Option.some(src));
    }
    return Option.some(Option.none());
  }
  return Option.none();
};

const resolveStageHookLines = (
  hook: Option.Option<string>,
  dialect: ShaderDialect,
  stage: HookStage,
): Readonly<{ fullOverride: Option.Option<string>; inlineLines: readonly string[] }> => {
  if (Option.isNone(hook)) {
    return { fullOverride: Option.none(), inlineLines: [] };
  }
  const fullOpt = resolveFullOverride(hook.value, dialect);
  if (Option.isSome(fullOpt)) {
    return { fullOverride: fullOpt.value, inlineLines: [] };
  }
  return { fullOverride: Option.none(), inlineLines: [resolveInlineHookLine(hook.value, stage)] };
};

const buildVertexWgsl = (hook: Option.Option<string>): string => {
  const resolved = resolveStageHookLines(hook, "wgsl", "vertex");
  if (Option.isSome(resolved.fullOverride)) {
    return resolved.fullOverride.value;
  }
  return EffArray.join(
    [
      "struct DrawUniforms {",
      "  uModelMatrix: mat4x4<f32>,",
      "  uViewProjMatrix: mat4x4<f32>,",
      "  uNormalMatrix: mat3x3<f32>,",
      "  uCameraPos: vec4<f32>,",
      "}",
      "@group(0) @binding(0) var<uniform> uDraw: DrawUniforms;",
      "struct VertexInput {",
      "  @location(0) aPosition: vec3<f32>,",
      "  @location(1) aNormal: vec3<f32>,",
      "  @location(2) aUv: vec2<f32>,",
      "}",
      "struct VertexOutput {",
      "  @builtin(position) position: vec4<f32>,",
      "  @location(0) vWorldPos: vec3<f32>,",
      "  @location(1) vNormal: vec3<f32>,",
      "  @location(2) vUv: vec2<f32>,",
      "}",
      "@vertex fn main(inVert: VertexInput) -> VertexOutput {",
      "  var worldPos = uDraw.uModelMatrix * vec4<f32>(inVert.aPosition, 1.0);",
      ...resolved.inlineLines,
      "  var outVert: VertexOutput;",
      "  outVert.position = uDraw.uViewProjMatrix * worldPos;",
      "  outVert.vWorldPos = worldPos.xyz;",
      "  outVert.vNormal = normalize(uDraw.uNormalMatrix * inVert.aNormal);",
      "  outVert.vUv = inVert.aUv;",
      "  return outVert;",
      "}",
    ],
    "\n",
  );
};

const buildVertexGlsl = (hook: Option.Option<string>): string => {
  const resolved = resolveStageHookLines(hook, "glsl", "vertex");
  if (Option.isSome(resolved.fullOverride)) {
    return resolved.fullOverride.value;
  }
  return EffArray.join(
    [
      "#version 300 es",
      "precision highp float;",
      "layout(location = 0) in vec3 aPosition;",
      "layout(location = 1) in vec3 aNormal;",
      "layout(location = 2) in vec2 aUv;",
      "uniform mat4 uModelMatrix;",
      "uniform mat4 uViewProjMatrix;",
      "uniform mat3 uNormalMatrix;",
      "out vec3 vWorldPos;",
      "out vec3 vNormal;",
      "out vec2 vUv;",
      "void main() {",
      "  vec4 worldPos = uModelMatrix * vec4(aPosition, 1.0);",
      ...resolved.inlineLines,
      "  vWorldPos = worldPos.xyz;",
      "  vNormal = normalize(uNormalMatrix * aNormal);",
      "  vUv = aUv;",
      "  gl_Position = uViewProjMatrix * worldPos;",
      "}",
    ],
    "\n",
  );
};

const wgslLightLoopContribution = (kind: MaterialKind): readonly string[] => {
  if (kind === "lambert") {
    return ["    litColor = litColor + (baseColor / PI_VAL) * radiance * nDotL;"];
  }
  if (kind === "toon") {
    return [
      "    let band = step(0.05, nDotL) * 0.35 + step(0.45, nDotL) * 0.35 + step(0.8, nDotL) * 0.3;",
      "    litColor = litColor + baseColor * radiance * band;",
    ];
  }
  if (kind === "phong") {
    return [
      "    let halfVec = normalize(lightDir + viewDir);",
      "    let shininess = mix(128.0, 8.0, rough);",
      "    let spec = pow(max(dot(norm, halfVec), 0.0), shininess) * 0.5;",
      "    litColor = litColor + (baseColor * nDotL / PI_VAL + vec3<f32>(spec)) * radiance;",
    ];
  }
  return [
    "    let halfVec = normalize(lightDir + viewDir);",
    "    let nDotH = max(dot(norm, halfVec), 0.0);",
    "    let vDotH = max(dot(viewDir, halfVec), 0.0);",
    "    let f0 = mix(vec3<f32>(0.04), baseColor, metal);",
    "    let fres = fSchlick(vDotH, f0);",
    "    let spec = fres * (dGgx(nDotH, rough) * vSmithGgx(nDotV, nDotL, rough));",
    "    let diff = baseColor * ((1.0 - metal) / PI_VAL) * (vec3<f32>(1.0) - fres);",
    "    var lobe = (diff + spec) * radiance * nDotL;",
    "    if (uClearcoat > 0.0) {",
    "      let coatF = fSchlick(vDotH, vec3<f32>(0.04)).x;",
    "      let coatSpec = coatF * dGgx(nDotH, coatRough) * vSmithGgx(nDotV, nDotL, coatRough);",
    "      lobe = lobe * (1.0 - uClearcoat * coatF) + vec3<f32>(uClearcoat * coatSpec) * radiance * nDotL;",
    "    }",
    "    litColor = litColor + lobe;",
  ];
};

const wgslLitBodyLines = (kind: MaterialKind, maxLights: number): readonly string[] => {
  if (kind === "basic") {
    return ["  var litColor = baseColor;"];
  }
  if (kind === "normal") {
    return ["  var litColor = normalize(vNormal) * 0.5 + vec3<f32>(0.5);"];
  }
  if (kind === "depth") {
    return [
      "  let distCam = length(uMaterial.uCameraAndDepth.xyz - vWorldPos);",
      "  let span = max(uMaterial.uCameraAndDepth.w - uMaterial.uRenderParams.w, 0.0001);",
      "  let depthNorm = 1.0 - clamp((distCam - uMaterial.uRenderParams.w) / span, 0.0, 1.0);",
      "  var litColor = vec3<f32>(depthNorm);",
    ];
  }
  return [
    "  let norm = normalize(vNormal);",
    "  let viewDir = normalize(uMaterial.uCameraAndDepth.xyz - vWorldPos);",
    "  let nDotV = max(dot(norm, viewDir), 0.0001);",
    "  let rough = clamp(uMaterial.uPbrParams.x, 0.045, 1.0);",
    "  let metal = clamp(uMaterial.uPbrParams.y, 0.0, 1.0);",
    "  let uClearcoat = clamp(uMaterial.uPbrParams.z, 0.0, 1.0);",
    "  let coatRough = clamp(uMaterial.uPbrParams.w, 0.045, 1.0);",
    "  var litColor = uMaterial.uEmissive.xyz * uMaterial.uEmissive.w;",
    "  litColor = litColor + uMaterial.uAmbientColor.xyz * baseColor * (1.0 - metal);",
    "  if (uMaterial.uHemiSky.w > 0.5) {",
    "    let hemiW = dot(norm, normalize(uMaterial.uHemiDir.xyz)) * 0.5 + 0.5;",
    "    let hemiIrr = mix(uMaterial.uHemiGround.xyz, uMaterial.uHemiSky.xyz, hemiW);",
    "    litColor = litColor + hemiIrr * baseColor * (1.0 - metal);",
    "  }",
    `  let lightCount = min(u32(uMaterial.uAmbientColor.w), ${String(maxLights)}u);`,
    "  for (var idx: u32 = 0u; idx < lightCount; idx = idx + 1u) {",
    "    let posType = uLights.lightPosType[idx];",
    "    let colorInt = uLights.lightColorInt[idx];",
    "    let dirDecay = uLights.lightDirDecay[idx];",
    "    let spotParams = uLights.lightSpotParams[idx];",
    "    let dirDist = evalLightDir(posType, vWorldPos);",
    "    let lightDir = dirDist.xyz;",
    "    let nDotL = max(dot(norm, lightDir), 0.0);",
    "    let atten = evalLightAtten(posType, colorInt, dirDecay, spotParams, lightDir, dirDist.w);",
    "    let radiance = colorInt.xyz * atten;",
    ...wgslLightLoopContribution(kind),
    "  }",
  ];
};

const wgslFragmentHeader = (maxLights: number): readonly string[] => [
  "struct MaterialUniforms {",
  "  uBaseColor: vec4<f32>,",
  "  uEmissive: vec4<f32>,",
  "  uPbrParams: vec4<f32>,",
  "  uRenderParams: vec4<f32>,",
  "  uCameraAndDepth: vec4<f32>,",
  "  uAmbientColor: vec4<f32>,",
  "  uHemiSky: vec4<f32>,",
  "  uHemiGround: vec4<f32>,",
  "  uHemiDir: vec4<f32>,",
  "}",
  "struct LightUniforms {",
  `  lightPosType: array<vec4<f32>, ${String(maxLights)}>,`,
  `  lightColorInt: array<vec4<f32>, ${String(maxLights)}>,`,
  `  lightDirDecay: array<vec4<f32>, ${String(maxLights)}>,`,
  `  lightSpotParams: array<vec4<f32>, ${String(maxLights)}>,`,
  "}",
  "@group(0) @binding(1) var<uniform> uMaterial: MaterialUniforms;",
  "@group(0) @binding(2) var<uniform> uLights: LightUniforms;",
  "@group(0) @binding(3) var uAlbedoMap: texture_2d<f32>;",
  "@group(0) @binding(4) var uAlbedoSampler: sampler;",
];

const buildFragmentWgsl = (
  material: MaterialDescriptor,
  toneMapping: ToneMappingKind,
  maxLights: number,
): string => {
  const hook = resolveStageHookLines(material.hooks.fragmentNode, "wgsl", "fragment");
  if (Option.isSome(hook.fullOverride)) {
    return hook.fullOverride.value;
  }
  const isUtility = material.kind === "normal" || material.kind === "depth";
  let finalLine =
    "  let finalRgb = linearToSrgbVec(applyToneMap(litColor, uMaterial.uRenderParams.x));";
  if (isUtility) {
    finalLine = "  let finalRgb = clamp(litColor, vec3<f32>(0.0), vec3<f32>(1.0));";
  }
  return EffArray.join(
    [
      ...wgslFragmentHeader(maxLights),
      WGSL_PBR_HELPERS,
      emitWgslToneAndSrgbChunk(toneMapping),
      "@fragment fn main(@location(0) vWorldPos: vec3<f32>, @location(1) vNormal: vec3<f32>, @location(2) vUv: vec2<f32>) -> @location(0) vec4<f32> {",
      "  let texSample = textureSample(uAlbedoMap, uAlbedoSampler, vUv);",
      "  let texRgb = mix(vec3<f32>(1.0), texSample.xyz, uMaterial.uRenderParams.z);",
      "  let texAlpha = mix(1.0, texSample.w, uMaterial.uRenderParams.z);",
      "  let outAlpha = uMaterial.uBaseColor.w * texAlpha;",
      "  if (uMaterial.uRenderParams.y > 0.0 && outAlpha < uMaterial.uRenderParams.y) { discard; }",
      "  let baseColor = uMaterial.uBaseColor.xyz * texRgb;",
      ...wgslLitBodyLines(material.kind, maxLights),
      ...hook.inlineLines,
      finalLine,
      "  return vec4<f32>(finalRgb, outAlpha);",
      "}",
    ],
    "\n",
  );
};

const glslLightLoopContribution = (kind: MaterialKind): readonly string[] => {
  if (kind === "lambert") {
    return ["    litColor += (baseColor / PI_VAL) * radiance * nDotL;"];
  }
  if (kind === "toon") {
    return [
      "    float band = step(0.05, nDotL) * 0.35 + step(0.45, nDotL) * 0.35 + step(0.8, nDotL) * 0.3;",
      "    litColor += baseColor * radiance * band;",
    ];
  }
  if (kind === "phong") {
    return [
      "    vec3 halfVec = normalize(lightDir + viewDir);",
      "    float shininess = mix(128.0, 8.0, rough);",
      "    float spec = pow(max(dot(norm, halfVec), 0.0), shininess) * 0.5;",
      "    litColor += (baseColor * nDotL / PI_VAL + vec3(spec)) * radiance;",
    ];
  }
  return [
    "    vec3 halfVec = normalize(lightDir + viewDir);",
    "    float nDotH = max(dot(norm, halfVec), 0.0);",
    "    float vDotH = max(dot(viewDir, halfVec), 0.0);",
    "    vec3 f0 = mix(vec3(0.04), baseColor, metal);",
    "    vec3 fres = fSchlick(vDotH, f0);",
    "    vec3 spec = fres * (dGgx(nDotH, rough) * vSmithGgx(nDotV, nDotL, rough));",
    "    vec3 diff = baseColor * ((1.0 - metal) / PI_VAL) * (vec3(1.0) - fres);",
    "    vec3 lobe = (diff + spec) * radiance * nDotL;",
    "    if (coat > 0.0) {",
    "      float coatF = fSchlick(vDotH, vec3(0.04)).r;",
    "      float coatSpec = coatF * dGgx(nDotH, coatRough) * vSmithGgx(nDotV, nDotL, coatRough);",
    "      lobe = lobe * (1.0 - coat * coatF) + vec3(coat * coatSpec) * radiance * nDotL;",
    "    }",
    "    litColor += lobe;",
  ];
};

const glslLitBodyLines = (kind: MaterialKind, maxLights: number): readonly string[] => {
  if (kind === "basic") {
    return ["  vec3 litColor = baseColor;"];
  }
  if (kind === "normal") {
    return ["  vec3 litColor = normalize(vNormal) * 0.5 + vec3(0.5);"];
  }
  if (kind === "depth") {
    return [
      "  float distCam = length(uCameraPos - vWorldPos);",
      "  float span = max(uFarPlane - uNearPlane, 0.0001);",
      "  float depthNorm = 1.0 - clamp((distCam - uNearPlane) / span, 0.0, 1.0);",
      "  vec3 litColor = vec3(depthNorm);",
    ];
  }
  return [
    "  vec3 norm = normalize(vNormal);",
    "  vec3 viewDir = normalize(uCameraPos - vWorldPos);",
    "  float nDotV = max(dot(norm, viewDir), 0.0001);",
    "  float rough = clamp(uRoughness, 0.045, 1.0);",
    "  float metal = clamp(uMetalness, 0.0, 1.0);",
    "  float coat = clamp(uClearcoat, 0.0, 1.0);",
    "  float coatRough = clamp(uClearcoatRoughness, 0.045, 1.0);",
    "  vec3 litColor = uEmissive * uEmissiveIntensity;",
    "  litColor += uAmbientColor * baseColor * (1.0 - metal);",
    "  if (uHasHemi > 0.5) {",
    "    float hemiW = dot(norm, normalize(uHemiDir)) * 0.5 + 0.5;",
    "    vec3 hemiIrr = mix(uHemiGround, uHemiSky, hemiW);",
    "    litColor += hemiIrr * baseColor * (1.0 - metal);",
    "  }",
    `  for (int idx = 0; idx < ${String(maxLights)}; idx++) {`,
    "    if (idx >= uLightCount) { break; }",
    "    vec4 posType = uLightPosType[idx];",
    "    vec4 colorInt = uLightColorInt[idx];",
    "    vec4 dirDecay = uLightDirDecay[idx];",
    "    vec4 spotParams = uLightSpotParams[idx];",
    "    vec4 dirDist = evalLightDir(posType, vWorldPos);",
    "    vec3 lightDir = dirDist.xyz;",
    "    float nDotL = max(dot(norm, lightDir), 0.0);",
    "    float atten = evalLightAtten(posType, colorInt, dirDecay, spotParams, lightDir, dirDist.w);",
    "    vec3 radiance = colorInt.rgb * atten;",
    ...glslLightLoopContribution(kind),
    "  }",
  ];
};

const glslFragmentHeader = (maxLights: number): readonly string[] => [
  "#version 300 es",
  "precision highp float;",
  "in vec3 vWorldPos;",
  "in vec3 vNormal;",
  "in vec2 vUv;",
  "uniform vec3 uBaseColor;",
  "uniform float uOpacity;",
  "uniform vec3 uEmissive;",
  "uniform float uEmissiveIntensity;",
  "uniform float uRoughness;",
  "uniform float uMetalness;",
  "uniform float uClearcoat;",
  "uniform float uClearcoatRoughness;",
  "uniform float uExposure;",
  "uniform float uAlphaTest;",
  "uniform float uHasAlbedoMap;",
  "uniform sampler2D uAlbedoMap;",
  "uniform vec3 uCameraPos;",
  "uniform float uNearPlane;",
  "uniform float uFarPlane;",
  "uniform vec3 uAmbientColor;",
  "uniform vec3 uHemiSky;",
  "uniform vec3 uHemiGround;",
  "uniform vec3 uHemiDir;",
  "uniform float uHasHemi;",
  "uniform int uLightCount;",
  `uniform vec4 uLightPosType[${String(maxLights)}];`,
  `uniform vec4 uLightColorInt[${String(maxLights)}];`,
  `uniform vec4 uLightDirDecay[${String(maxLights)}];`,
  `uniform vec4 uLightSpotParams[${String(maxLights)}];`,
  "layout(location = 0) out vec4 fragColor;",
];

const buildFragmentGlsl = (
  material: MaterialDescriptor,
  toneMapping: ToneMappingKind,
  maxLights: number,
): string => {
  const hook = resolveStageHookLines(material.hooks.fragmentNode, "glsl", "fragment");
  if (Option.isSome(hook.fullOverride)) {
    return hook.fullOverride.value;
  }
  const isUtility = material.kind === "normal" || material.kind === "depth";
  let finalLine = "  vec3 finalRgb = linearToSrgbVec(applyToneMap(litColor, uExposure));";
  if (isUtility) {
    finalLine = "  vec3 finalRgb = clamp(litColor, 0.0, 1.0);";
  }
  return EffArray.join(
    [
      ...glslFragmentHeader(maxLights),
      GLSL_PBR_HELPERS,
      emitGlslToneAndSrgbChunk(toneMapping),
      "void main() {",
      "  vec4 texSample = texture(uAlbedoMap, vUv);",
      "  vec3 texRgb = mix(vec3(1.0), texSample.rgb, uHasAlbedoMap);",
      "  float texAlpha = mix(1.0, texSample.a, uHasAlbedoMap);",
      "  float outAlpha = uOpacity * texAlpha;",
      "  if (uAlphaTest > 0.0 && outAlpha < uAlphaTest) { discard; }",
      "  vec3 baseColor = uBaseColor * texRgb;",
      ...glslLitBodyLines(material.kind, maxLights),
      ...hook.inlineLines,
      finalLine,
      "  fragColor = vec4(finalRgb, outAlpha);",
      "}",
    ],
    "\n",
  );
};

export const compileMaterialShaders = (spec: MaterialShaderSpec): CompiledMaterialShaders => {
  const toneMapping = spec.toneMapping ?? "none";
  const maxLights = EffNumber.clamp(Math.trunc(spec.maxLights ?? MAX_MATERIAL_LIGHTS), {
    minimum: ONE,
    maximum: MAX_MATERIAL_LIGHTS,
  });
  return {
    vertexWgsl: buildVertexWgsl(spec.material.hooks.vertexNode),
    fragmentWgsl: buildFragmentWgsl(spec.material, toneMapping, maxLights),
    vertexGlsl: buildVertexGlsl(spec.material.hooks.vertexNode),
    fragmentGlsl: buildFragmentGlsl(spec.material, toneMapping, maxLights),
  };
};
