import { Array as EffArray, Option } from "effect";

import type { MaterialDescriptor, MaterialKind } from "#/types.ts";

import { WGSL_PBR_HELPERS, emitWgslToneAndSrgbChunk } from "./material-shader-chunks.ts";
import {
  emitBaseAndMaskOverrides,
  emitPostLightHookLines,
  emitSetupPosViewLines,
  emitSurfaceOverrides,
  emitVertexSlotLines,
  rewriteWgslDepthSamples,
  syncMutatedVertLocals,
  wgslUserBindingHeader,
  wgslUserUniformLocals,
} from "./material-shader-slots.ts";
import type { FragCompileContext, VertCompileContext } from "./material-shader-slots.ts";
import {
  emitReferencedAliases,
  wgslExtraVertInputs,
  wgslFragVaryingLocals,
  wgslVaryingAssignLines,
  wgslVaryingStructFields,
  wgslVertexAttrLocals,
} from "./material-tsl-aliases.ts";
import { compileHookInput, extractMrtNormalHook, resolveStageHook } from "./material-tsl-hooks.ts";

/** @hime5 effect-three.renderer.material-wgsl.draw-struct */
export const WGSL_DRAW_UNIFORM_HEADER: readonly string[] = [
  "struct DrawUniforms {",
  "  uModelMatrix: mat4x4<f32>,",
  "  uViewProjMatrix: mat4x4<f32>,",
  "  uNormalMatrix: mat3x3<f32>,",
  "  uCameraPos: vec4<f32>,",
  "  uViewMatrix: mat4x4<f32>,",
  "  uProjMatrix: mat4x4<f32>,",
  "}",
  "@group(0) @binding(0) var<uniform> uDraw: DrawUniforms;",
];

/** @hime5 effect-three.renderer.material-wgsl.mat-struct */
export const WGSL_MATERIAL_UNIFORM_STRUCT: readonly string[] = [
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
  "  uResolution: vec4<f32>,",
  "  uViewMatrix: mat4x4<f32>,",
  "  uLightShadowMatrix: mat4x4<f32>,",
  "}",
];

/** @hime5 effect-three.renderer.material-wgsl.shadow-helper */
const WGSL_SHADOW_HELPER: readonly string[] = [
  "@group(0) @binding(5) var uShadowMap: texture_depth_2d;",
  "@group(0) @binding(6) var uShadowSampler: sampler_comparison;",
  "fn sampleShadowFactor(worldPos: vec3<f32>) -> f32 {",
  "  let clipPos = uMaterial.uLightShadowMatrix * vec4<f32>(worldPos, 1.0);",
  "  let ndc = clipPos.xyz / max(clipPos.w, 1e-6);",
  "  let suv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);",
  "  let bias = select(uMaterial.uHemiDir.w, 0.002, uMaterial.uHemiDir.w <= 0.0);",
  "  let cmpDepth = clamp(ndc.z - bias, 0.0, 1.0);",
  "  let raw = textureSampleCompare(uShadowMap, uShadowSampler, clamp(suv, vec2<f32>(0.0), vec2<f32>(1.0)), cmpDepth);",
  "  let inBounds = suv.x >= 0.0 && suv.x <= 1.0 && suv.y >= 0.0 && suv.y <= 1.0 && ndc.z >= 0.0 && ndc.z <= 1.0;",
  "  return select(1.0, raw, inBounds);",
  "}",
];

export const wgslModelMatLines = (hasInstanceMatrix: boolean): readonly string[] => {
  if (hasInstanceMatrix) {
    return [
      "  let instMat = mat4x4<f32>(inVert.aInstMat0, inVert.aInstMat1, inVert.aInstMat2, inVert.aInstMat3);",
      "  let modelMat = uDraw.uModelMatrix * instMat;",
      "  let vertNormMat = mat3x3<f32>(modelMat[0].xyz, modelMat[1].xyz, modelMat[2].xyz);",
    ];
  }
  return ["  let modelMat = uDraw.uModelMatrix;", "  let vertNormMat = uDraw.uNormalMatrix;"];
};

const buildWgslFullscreenVertex = (ctx: VertCompileContext): string =>
  EffArray.join(
    [
      ...WGSL_DRAW_UNIFORM_HEADER,
      "struct VertexOutput {",
      "  @builtin(position) position: vec4<f32>,",
      ...wgslVaryingStructFields(ctx.resources.varyings),
      "}",
      "@vertex fn main(@builtin(vertex_index) vid: u32) -> VertexOutput {",
      "  _ = uDraw.uCameraPos;",
      "  var pos = vec2<f32>(-1.0, -1.0);",
      "  if (vid == 1u) { pos = vec2<f32>(3.0, -1.0); }",
      "  if (vid == 2u) { pos = vec2<f32>(-1.0, 3.0); }",
      "  var outVert: VertexOutput;",
      "  outVert.position = vec4<f32>(pos, 0.0, 1.0);",
      "  outVert.vWorldPos = vec3<f32>(pos, 0.0);",
      "  outVert.vNormal = vec3<f32>(0.0, 0.0, 1.0);",
      "  outVert.vUv = vec2<f32>(pos.x * 0.5 + 0.5, 0.5 - pos.y * 0.5);",
      "  outVert.vLocalPos = vec3<f32>(pos, 0.0);",
      "  return outVert;",
      "}",
    ],
    "\n",
  );

const wgslVertexHeader = (ctx: VertCompileContext): readonly string[] => [
  ...WGSL_DRAW_UNIFORM_HEADER,
  ...wgslUserBindingHeader(ctx.resources, "vertex"),
  "struct VertexInput {",
  "  @location(0) aPosition: vec3<f32>,",
  "  @location(1) aNormal: vec3<f32>,",
  "  @location(2) aUv: vec2<f32>,",
  ...wgslExtraVertInputs(ctx.resources.extraVertAttrs, ctx.hasInstanceMatrix),
  "}",
  "struct VertexOutput {",
  "  @builtin(position) position: vec4<f32>,",
  ...wgslVaryingStructFields(ctx.resources.varyings),
  "}",
];

const wgslClipOverrideLine = (resolved: ReturnType<typeof resolveStageHook>): readonly string[] => {
  if (resolved.isClipOverride && Option.isSome(resolved.clipExpr)) {
    return [`  outVert.position = ${resolved.clipExpr.value};`];
  }
  return [];
};

const buildWgslStandardVertexBody = (
  ctx: VertCompileContext,
  resolved: ReturnType<typeof resolveStageHook>,
): readonly string[] => {
  const slotLines = emitVertexSlotLines(ctx.material, "wgsl", ctx.coord);
  const viewLines = emitSetupPosViewLines(ctx.material, "wgsl", ctx.coord);
  const varyAssign = wgslVaryingAssignLines(ctx.resources.varyings);
  const clipOverride = wgslClipOverrideLine(resolved);
  const corpus = EffArray.join(
    [
      ...slotLines,
      ...viewLines,
      ...resolved.statements,
      ...resolved.inlineLines,
      ...clipOverride,
      ...varyAssign,
    ],
    "\n",
  );
  return rewriteWgslDepthSamples(
    [
      "@vertex fn main(inVert: VertexInput) -> VertexOutput {",
      ...wgslModelMatLines(ctx.hasInstanceMatrix),
      ...wgslUserUniformLocals(ctx.resources, "vertex", corpus),
      ...wgslVertexAttrLocals(ctx.resources.extraVertAttrs, corpus),
      ...emitReferencedAliases(corpus, "wgsl", "vertex"),
      "  var localPos = inVert.aPosition;",
      "  var localNorm = inVert.aNormal;",
      ...slotLines,
      ...syncMutatedVertLocals(slotLines),
      "  var worldPos = modelMat * vec4<f32>(localPos, 1.0);",
      ...resolved.statements,
      ...resolved.inlineLines,
      "  var outVert: VertexOutput;",
      "  outVert.position = uDraw.uViewProjMatrix * worldPos;",
      ...viewLines,
      ...clipOverride,
      "  outVert.vWorldPos = worldPos.xyz;",
      "  outVert.vNormal = normalize(vertNormMat * localNorm);",
      "  outVert.vUv = inVert.aUv;",
      "  outVert.vLocalPos = localPos;",
      ...varyAssign,
      "  return outVert;",
      "}",
    ],
    ctx.resources.userTextures,
  );
};

export const buildMaterialVertexWgsl = (ctx: VertCompileContext): string => {
  const resolved = resolveStageHook(ctx.material.hooks.vertexNode, "wgsl", "vertex");
  if (Option.isSome(resolved.fullOverride)) {
    return resolved.fullOverride.value;
  }
  if (ctx.fullscreenQuad) {
    return buildWgslFullscreenVertex(ctx);
  }
  return EffArray.join(
    [...wgslVertexHeader(ctx), ...buildWgslStandardVertexBody(ctx, resolved)],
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
    "    if (coatVal > 0.0) {",
    "      let coatF = fSchlick(vDotH, vec3<f32>(0.04)).x;",
    "      let coatSpec = coatF * dGgx(nDotH, coatRough) * vSmithGgx(nDotV, nDotL, coatRough);",
    "      lobe = lobe * (1.0 - coatVal * coatF) + vec3<f32>(coatVal * coatSpec) * radiance * nDotL;",
    "    }",
    "    litColor = litColor + lobe;",
  ];
};

const wgslShadowFactorLines = (ctx: FragCompileContext): readonly string[] => {
  if (!ctx.hasShadowMap) {
    return ["  let shadowFactor = 1.0;"];
  }
  const customOpt = compileHookInput(Option.fromUndefinedOr(ctx.customShadowNode), "wgsl");
  if (Option.isSome(customOpt)) {
    return [
      "  let _baseShadow = sampleShadowFactor(vWorldPos);",
      "  _ = _baseShadow;",
      ...customOpt.value.statements,
      `  let shadowFactor = clamp(${customOpt.value.code}, 0.0, 1.0);`,
    ];
  }
  return ["  let shadowFactor = sampleShadowFactor(vWorldPos);"];
};

const wgslUnlitKeepShadow = (hasShadowMap: boolean): readonly string[] => {
  if (hasShadowMap) {
    return ["  _ = sampleShadowFactor(vWorldPos);"];
  }
  return [];
};

const wgslPbrLightLoopLines = (ctx: FragCompileContext): readonly string[] => [
  ...wgslShadowFactorLines(ctx),
  "  var norm = normalize(vNormal);",
  "  let viewDir = normalize(uMaterial.uCameraAndDepth.xyz - vWorldPos);",
  "  var rough = clamp(uMaterial.uPbrParams.x, 0.045, 1.0);",
  "  var metal = clamp(uMaterial.uPbrParams.y, 0.0, 1.0);",
  "  var coatVal = clamp(uMaterial.uPbrParams.z, 0.0, 1.0);",
  "  var coatRough = clamp(uMaterial.uPbrParams.w, 0.045, 1.0);",
  "  var aoFactor = 1.0;",
  "  var emissiveCol = uMaterial.uEmissive.xyz * uMaterial.uEmissive.w;",
  ...emitSurfaceOverrides(ctx.material, "wgsl"),
  "  let nDotV = max(dot(norm, viewDir), 0.0001);",
  "  var litColor = emissiveCol;",
  "  litColor = litColor + uMaterial.uAmbientColor.xyz * baseColor * (1.0 - metal) * aoFactor;",
  "  if (uMaterial.uHemiSky.w > 0.5) {",
  "    let hemiW = dot(norm, normalize(uMaterial.uHemiDir.xyz)) * 0.5 + 0.5;",
  "    let hemiIrr = mix(uMaterial.uHemiGround.xyz, uMaterial.uHemiSky.xyz, hemiW);",
  "    litColor = litColor + hemiIrr * baseColor * (1.0 - metal) * aoFactor;",
  "  }",
  `  let lightCount = min(u32(uMaterial.uAmbientColor.w), ${String(ctx.maxLights)}u);`,
  "  for (var idx: u32 = 0u; idx < lightCount; idx = idx + 1u) {",
  "    let posType = uLights.lightPosType[idx];",
  "    let colorInt = uLights.lightColorInt[idx];",
  "    let dirDecay = uLights.lightDirDecay[idx];",
  "    let spotParams = uLights.lightSpotParams[idx];",
  "    let dirDist = evalLightDir(posType, vWorldPos);",
  "    let lightDir = dirDist.xyz;",
  "    let nDotL = max(dot(norm, lightDir), 0.0);",
  "    let atten = evalLightAtten(posType, colorInt, dirDecay, spotParams, lightDir, dirDist.w);",
  "    let lightShadow = select(1.0, shadowFactor, posType.w < 1.5);",
  "    let radiance = colorInt.xyz * atten * lightShadow;",
  ...wgslLightLoopContribution(ctx.material.kind),
  "  }",
];

const wgslLitBodyLines = (ctx: FragCompileContext): readonly string[] => {
  const { kind } = ctx.material;
  if (kind === "basic" || kind === "node" || kind === "line-basic" || kind === "line-dashed") {
    return [...wgslUnlitKeepShadow(ctx.hasShadowMap), "  var litColor = baseColor;"];
  }
  if (kind === "normal") {
    return [
      ...wgslUnlitKeepShadow(ctx.hasShadowMap),
      "  var litColor = normalize(vNormal) * 0.5 + vec3<f32>(0.5);",
    ];
  }
  if (kind === "depth") {
    return [
      ...wgslUnlitKeepShadow(ctx.hasShadowMap),
      "  let distCam = length(uMaterial.uCameraAndDepth.xyz - vWorldPos);",
      "  let span = max(uMaterial.uCameraAndDepth.w - uMaterial.uRenderParams.w, 0.0001);",
      "  let depthNorm = 1.0 - clamp((distCam - uMaterial.uRenderParams.w) / span, 0.0, 1.0);",
      "  var litColor = vec3<f32>(depthNorm);",
    ];
  }
  return wgslPbrLightLoopLines(ctx);
};

const wgslFragmentHeader = (ctx: FragCompileContext): readonly string[] => {
  const base: string[] = [
    ...WGSL_MATERIAL_UNIFORM_STRUCT,
    "struct LightUniforms {",
    `  lightPosType: array<vec4<f32>, ${String(ctx.maxLights)}>,`,
    `  lightColorInt: array<vec4<f32>, ${String(ctx.maxLights)}>,`,
    `  lightDirDecay: array<vec4<f32>, ${String(ctx.maxLights)}>,`,
    `  lightSpotParams: array<vec4<f32>, ${String(ctx.maxLights)}>,`,
    "}",
    "@group(0) @binding(1) var<uniform> uMaterial: MaterialUniforms;",
    "@group(0) @binding(2) var<uniform> uLights: LightUniforms;",
    "@group(0) @binding(3) var uAlbedoMap: texture_2d<f32>;",
    "@group(0) @binding(4) var uAlbedoSampler: sampler;",
  ];
  if (ctx.hasShadowMap) {
    base.push(...WGSL_SHADOW_HELPER);
  }
  base.push(
    ...wgslUserBindingHeader(ctx.resources, "fragment"),
    "struct FragmentInput {",
    "  @builtin(position) fragCoord: vec4<f32>,",
    ...wgslVaryingStructFields(ctx.resources.varyings),
    "}",
  );
  if (ctx.hasMrtNormal) {
    base.push(
      "struct FragOut {",
      "  @location(0) color: vec4<f32>,",
      "  @location(1) normal: vec4<f32>,",
      "}",
    );
  }
  return base;
};

const wgslOutRgbLine = (premultiplied: boolean): string => {
  if (premultiplied) {
    return "  let outRgb = finalRgb * outAlpha;";
  }
  return "  let outRgb = finalRgb;";
};

const buildWgslReturnLines = (ctx: FragCompileContext): readonly string[] => {
  const outRgbLine = wgslOutRgbLine(ctx.material.premultipliedAlpha);
  if (!ctx.hasMrtNormal) {
    return [outRgbLine, "  return vec4<f32>(outRgb, outAlpha);"];
  }
  const mrtHook = extractMrtNormalHook(ctx.material.hooks.mrtNode, "wgsl");
  if (Option.isSome(mrtHook)) {
    return [
      outRgbLine,
      ...mrtHook.value.statements,
      `  return FragOut(vec4<f32>(outRgb, outAlpha), ${mrtHook.value.code});`,
    ];
  }
  return [
    outRgbLine,
    "  return FragOut(vec4<f32>(outRgb, outAlpha), vec4<f32>(normalize(vNormal) * 0.5 + vec3<f32>(0.5), 1.0));",
  ];
};

const wgslToneFinalLine = (material: MaterialDescriptor): string => {
  if (!material.toneMapped) {
    return "  let finalRgb = litColor;";
  }
  if (material.kind === "normal" || material.kind === "depth") {
    return "  let finalRgb = clamp(litColor, vec3<f32>(0.0), vec3<f32>(1.0));";
  }
  return "  let finalRgb = linearToSrgbVec(applyToneMap(litColor, uMaterial.uRenderParams.x));";
};

const wgslFragReturnType = (hasMrtNormal: boolean): string => {
  if (hasMrtNormal) {
    return "FragOut";
  }
  return "@location(0) vec4<f32>";
};

export const buildMaterialFragmentWgsl = (ctx: FragCompileContext): string => {
  const hook = resolveStageHook(ctx.material.hooks.fragmentNode, "wgsl", "fragment");
  if (Option.isSome(hook.fullOverride)) {
    return hook.fullOverride.value;
  }
  const preLines = emitBaseAndMaskOverrides(ctx.material, "wgsl");
  const litLines = wgslLitBodyLines(ctx);
  const postLines = emitPostLightHookLines(ctx, "wgsl");
  const retLines = buildWgslReturnLines(ctx);
  const corpus = EffArray.join(
    [...preLines, ...litLines, ...postLines, ...hook.statements, ...hook.inlineLines, ...retLines],
    "\n",
  );
  const body = rewriteWgslDepthSamples(
    [
      `@fragment fn main(inFrag: FragmentInput) -> ${wgslFragReturnType(ctx.hasMrtNormal)} {`,
      "  _ = uLights.lightPosType[0];",
      ...wgslFragVaryingLocals(ctx.resources.varyings),
      ...wgslUserUniformLocals(ctx.resources, "fragment", corpus),
      ...emitReferencedAliases(corpus, "wgsl", "fragment"),
      "  let texSample = textureSample(uAlbedoMap, uAlbedoSampler, vUv);",
      "  let texRgb = mix(vec3<f32>(1.0), texSample.xyz, uMaterial.uRenderParams.z);",
      "  let texAlpha = mix(1.0, texSample.w, uMaterial.uRenderParams.z);",
      "  var outAlpha = uMaterial.uBaseColor.w * texAlpha;",
      "  var baseColor = uMaterial.uBaseColor.xyz * texRgb;",
      ...preLines,
      "  if (uMaterial.uRenderParams.y > 0.0 && outAlpha < uMaterial.uRenderParams.y) { discard; }",
      ...litLines,
      ...postLines,
      ...hook.statements,
      ...hook.inlineLines,
      wgslToneFinalLine(ctx.material),
      ...retLines,
      "}",
    ],
    ctx.resources.userTextures,
  );
  return EffArray.join(
    [
      ...wgslFragmentHeader(ctx),
      WGSL_PBR_HELPERS,
      emitWgslToneAndSrgbChunk(ctx.toneMapping),
      ...body,
    ],
    "\n",
  );
};
