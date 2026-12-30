import { Array as EffArray, Option } from "effect";

import type { MaterialDescriptor, MaterialKind } from "#/types.ts";

import { GLSL_PBR_HELPERS, emitGlslToneAndSrgbChunk } from "./material-shader-chunks.ts";
import {
  emitBaseAndMaskOverrides,
  emitPostLightHookLines,
  emitSetupPosViewLines,
  emitSurfaceOverrides,
  emitVertexSlotLines,
  glslUserBindingHeader,
  syncMutatedVertLocals,
} from "./material-shader-slots.ts";
import type { FragCompileContext, VertCompileContext } from "./material-shader-slots.ts";
import { emitReferencedAliases, hasShaderIdent } from "./material-tsl-aliases.ts";
import { compileHookInput, extractMrtNormalHook, resolveStageHook } from "./material-tsl-hooks.ts";
import {
  emitCustomLightNodeLines,
  emitVertPostPositionUpdates,
} from "./material-tsl-light-bindings.ts";
import {
  assembleFragCorpus,
  glslExtraVertInputs,
  glslFragAttrVaryingLocals,
  glslModelMatLines,
  glslVaryingDecls,
  glslVertVaryingAssignLines,
} from "./material-tsl-stmts.ts";

export {
  glslExtraVertInputs,
  glslFragAttrVaryingLocals,
  glslModelMatLines,
  glslVaryingDecls,
  glslVertVaryingAssignLines,
} from "./material-tsl-stmts.ts";

/** @hime5 effect-three.renderer.material-glsl.shadow-helper */
const GLSL_SHADOW_HELPER: readonly string[] = [
  "uniform highp sampler2DShadow uShadowMap;",
  "uniform float uShadowBias;",
  "float sampleShadowFactor(vec3 worldPos) {",
  "  vec4 clipPos = uLightShadowMatrix * vec4(worldPos, 1.0);",
  "  vec3 ndc = clipPos.xyz / max(clipPos.w, 1e-6);",
  "  vec3 sc = ndc * 0.5 + vec3(0.5);",
  "  float bias = uShadowBias;",
  "  if (bias <= 0.0) { bias = 0.002; }",
  "  float raw = texture(uShadowMap, vec3(clamp(sc.xy, vec2(0.0), vec2(1.0)), clamp(sc.z - bias, 0.0, 1.0)));",
  "  if (sc.x < 0.0 || sc.x > 1.0 || sc.y < 0.0 || sc.y > 1.0 || sc.z < 0.0 || sc.z > 1.0) {",
  "    return 1.0;",
  "  }",
  "  return raw;",
  "}",
];

const buildGlslFullscreenVertex = (ctx: VertCompileContext): string =>
  EffArray.join(
    [
      "#version 300 es",
      "precision highp float;",
      ...glslVaryingDecls(ctx.resources.varyings, true),
      "void main() {",
      "  vec2 pos = vec2(-1.0, -1.0);",
      "  if (gl_VertexID == 1) { pos = vec2(3.0, -1.0); }",
      "  if (gl_VertexID == 2) { pos = vec2(-1.0, 3.0); }",
      "  gl_Position = vec4(pos, 0.0, 1.0);",
      "  vWorldPos = vec3(pos, 0.0);",
      "  vNormal = vec3(0.0, 0.0, 1.0);",
      "  vUv = pos * 0.5 + vec2(0.5);",
      "  vLocalPos = vec3(pos, 0.0);",
      "}",
    ],
    "\n",
  );

const glslVertexHeader = (ctx: VertCompileContext): readonly string[] => [
  "#version 300 es",
  "precision highp float;",
  "precision highp sampler2DArray;",
  "precision highp sampler2DShadow;",
  "layout(location = 0) in vec3 aPosition;",
  "layout(location = 1) in vec3 aNormal;",
  "layout(location = 2) in vec2 aUv;",
  ...glslExtraVertInputs(ctx.resources.extraVertAttrs, ctx.hasInstanceMatrix),
  "uniform mat4 uModelMatrix;",
  "uniform mat4 uViewProjMatrix;",
  "uniform mat3 uNormalMatrix;",
  "uniform mat4 uViewMatrix;",
  "uniform mat4 uProjMatrix;",
  "uniform mat4 uCameraWorldMatrix;",
  "uniform vec3 uCameraPos;",
  ...glslUserBindingHeader(ctx.resources, "vertex"),
  ...glslVaryingDecls(ctx.resources.varyings, true),
];

const glslClipOverrideLine = (resolved: ReturnType<typeof resolveStageHook>): readonly string[] => {
  if (resolved.isClipOverride && Option.isSome(resolved.clipExpr)) {
    return [`  gl_Position = ${resolved.clipExpr.value};`];
  }
  return [];
};

const buildGlslStandardVertexBody = (
  ctx: VertCompileContext,
  resolved: ReturnType<typeof resolveStageHook>,
): readonly string[] => {
  const slotLines = emitVertexSlotLines(ctx.material, "glsl", ctx.coord);
  const viewLines = emitSetupPosViewLines(ctx.material, "glsl", ctx.coord);
  const varyAssign = glslVertVaryingAssignLines(ctx.resources.varyings);
  const clipOverride = glslClipOverrideLine(resolved);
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
  return [
    "void main() {",
    ...glslModelMatLines(ctx.hasInstanceMatrix),
    ...emitReferencedAliases(corpus, "glsl", "vertex"),
    "  vec3 localPos = aPosition;",
    "  vec3 localNorm = aNormal;",
    ...slotLines,
    ...syncMutatedVertLocals(slotLines),
    "  vec4 worldPos = modelMat * vec4(localPos, 1.0);",
    ...emitVertPostPositionUpdates(corpus, "glsl"),
    ...resolved.statements,
    ...resolved.inlineLines,
    "  vWorldPos = worldPos.xyz;",
    "  vNormal = normalize(vertNormMat * localNorm);",
    "  vUv = aUv;",
    "  vLocalPos = localPos;",
    ...varyAssign,
    "  gl_Position = uViewProjMatrix * worldPos;",
    ...viewLines,
    ...clipOverride,
    "}",
  ];
};

export const buildMaterialVertexGlsl = (ctx: VertCompileContext): string => {
  const resolved = resolveStageHook(ctx.material.hooks.vertexNode, "glsl", "vertex");
  if (Option.isSome(resolved.fullOverride)) {
    return resolved.fullOverride.value;
  }
  if (ctx.fullscreenQuad) {
    return buildGlslFullscreenVertex(ctx);
  }
  return EffArray.join(
    [...glslVertexHeader(ctx), ...buildGlslStandardVertexBody(ctx, resolved)],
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
    "    if (coatVal > 0.0) {",
    "      float coatF = fSchlick(vDotH, vec3(0.04)).r;",
    "      float coatSpec = coatF * dGgx(nDotH, coatRough) * vSmithGgx(nDotV, nDotL, coatRough);",
    "      lobe = lobe * (1.0 - coatVal * coatF) + vec3(coatVal * coatSpec) * radiance * nDotL;",
    "    }",
    "    litColor += lobe;",
  ];
};

const glslShadowFactorLines = (
  ctx: FragCompileContext,
  needsShadowFactor: boolean,
): readonly string[] => {
  if (!ctx.hasShadowMap) {
    if (needsShadowFactor) {
      return ["  float shadowFactor = 1.0;"];
    }
    return [];
  }
  const customOpt = compileHookInput(Option.fromUndefinedOr(ctx.customShadowNode), "glsl");
  if (Option.isSome(customOpt)) {
    return [
      ...customOpt.value.statements,
      `  float shadowFactor = clamp(${customOpt.value.code}, 0.0, 1.0);`,
    ];
  }
  return ["  float shadowFactor = sampleShadowFactor(vWorldPos);"];
};

const glslPbrLightLoopLines = (ctx: FragCompileContext): readonly string[] => [
  "  vec3 norm = normalize(vNormal);",
  "  vec3 viewDir = normalize(uCameraPos - vWorldPos);",
  "  float rough = clamp(uRoughness, 0.045, 1.0);",
  "  float metal = clamp(uMetalness, 0.0, 1.0);",
  "  float coatVal = clamp(uClearcoat, 0.0, 1.0);",
  "  float coatRough = clamp(uClearcoatRoughness, 0.045, 1.0);",
  "  float aoFactor = 1.0;",
  "  vec3 emissiveCol = uEmissive * uEmissiveIntensity;",
  ...emitSurfaceOverrides(ctx.material, "glsl"),
  "  float nDotV = max(dot(norm, viewDir), 0.0001);",
  "  vec3 litColor = emissiveCol;",
  "  litColor += uAmbientColor * baseColor * (1.0 - metal) * aoFactor;",
  "  if (uHasHemi > 0.5) {",
  "    float hemiW = dot(norm, normalize(uHemiDir)) * 0.5 + 0.5;",
  "    vec3 hemiIrr = mix(uHemiGround, uHemiSky, hemiW);",
  "    litColor += hemiIrr * baseColor * (1.0 - metal) * aoFactor;",
  "  }",
  `  for (int idx = 0; idx < ${String(ctx.maxLights)}; idx++) {`,
  "    if (idx >= uLightCount) { break; }",
  "    vec4 posType = uLightPosType[idx];",
  "    vec4 colorInt = uLightColorInt[idx];",
  "    vec4 dirDecay = uLightDirDecay[idx];",
  "    vec4 spotParams = uLightSpotParams[idx];",
  "    vec4 dirDist = evalLightDir(posType, vWorldPos);",
  "    vec3 lightDir = dirDist.xyz;",
  "    float nDotL = max(dot(norm, lightDir), 0.0);",
  "    float atten = evalLightAtten(posType, colorInt, dirDecay, spotParams, lightDir, dirDist.w);",
  ...emitCustomLightNodeLines(ctx.customLightNodes, "glsl"),
  "    float lightShadow = 1.0;",
  "    if (posType.w < 1.5) { lightShadow = shadowFactor; }",
  "    vec3 radiance = colorInt.rgb * atten * lightShadow;",
  ...glslLightLoopContribution(ctx.material.kind),
  "  }",
];

const glslLitBodyLines = (ctx: FragCompileContext): readonly string[] => {
  const { kind } = ctx.material;
  if (kind === "basic" || kind === "node" || kind === "line-basic" || kind === "line-dashed") {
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
  return glslPbrLightLoopLines(ctx);
};

/** @hime5 effect-three.renderer.material-glsl.frag-base-uniforms */
const GLSL_FRAG_BASE_UNIFORMS: readonly string[] = [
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
  "uniform vec2 uResolution;",
  "uniform mat4 uViewMatrix;",
  "uniform mat4 uProjMatrix;",
  "uniform mat4 uCameraWorldMatrix;",
  "uniform vec3 uAmbientColor;",
  "uniform vec3 uHemiSky;",
  "uniform vec3 uHemiGround;",
  "uniform vec3 uHemiDir;",
  "uniform float uHasHemi;",
  "uniform int uLightCount;",
];

const glslFragmentHeader = (
  ctx: FragCompileContext,
  needsLightShadowMat: boolean,
): readonly string[] => {
  const base: string[] = [
    "#version 300 es",
    "precision highp float;",
    "precision highp sampler2DArray;",
    "precision highp sampler2DShadow;",
    ...glslVaryingDecls(ctx.resources.varyings, false),
    ...GLSL_FRAG_BASE_UNIFORMS,
    `uniform vec4 uLightPosType[${String(ctx.maxLights)}];`,
    `uniform vec4 uLightColorInt[${String(ctx.maxLights)}];`,
    `uniform vec4 uLightDirDecay[${String(ctx.maxLights)}];`,
    `uniform vec4 uLightSpotParams[${String(ctx.maxLights)}];`,
  ];
  if (ctx.hasShadowMap || needsLightShadowMat) {
    base.push("uniform mat4 uLightShadowMatrix;");
  }
  if (ctx.hasShadowMap) {
    base.push(...GLSL_SHADOW_HELPER);
  }
  base.push(
    ...glslUserBindingHeader(ctx.resources, "fragment"),
    "layout(location = 0) out vec4 fragColor;",
  );
  if (ctx.hasMrtNormal) {
    base.push("layout(location = 1) out vec4 fragNormal;");
  }
  return base;
};

const glslOutRgbLine = (premultiplied: boolean): string => {
  if (premultiplied) {
    return "  vec3 outRgb = finalRgb * outAlpha;";
  }
  return "  vec3 outRgb = finalRgb;";
};

const buildGlslReturnLines = (ctx: FragCompileContext): readonly string[] => {
  const lines: string[] = [
    glslOutRgbLine(ctx.material.premultipliedAlpha),
    "  fragColor = vec4(outRgb, outAlpha);",
  ];
  if (!ctx.hasMrtNormal) {
    return lines;
  }
  const mrtHook = extractMrtNormalHook(ctx.material.hooks.mrtNode, "glsl");
  if (Option.isSome(mrtHook)) {
    return [...lines, ...mrtHook.value.statements, `  fragNormal = ${mrtHook.value.code};`];
  }
  return [...lines, "  fragNormal = vec4(normalize(vNormal) * 0.5 + vec3(0.5), 1.0);"];
};

const glslToneFinalLine = (material: MaterialDescriptor): string => {
  if (!material.toneMapped) {
    return "  vec3 finalRgb = litColor;";
  }
  if (material.kind === "normal" || material.kind === "depth") {
    return "  vec3 finalRgb = clamp(litColor, 0.0, 1.0);";
  }
  return "  vec3 finalRgb = linearToSrgbVec(applyToneMap(litColor, uExposure));";
};

const glslShadowAliasLines = (ctx: FragCompileContext, baseCorpus: string): readonly string[] => {
  const needsAlias = hasShaderIdent(baseCorpus, "tsl_shadowFactor");
  const needsFactor = needsAlias || hasShaderIdent(baseCorpus, "shadowFactor");
  const lines = glslShadowFactorLines(ctx, needsFactor);
  if (needsAlias) {
    return [...lines, "  float tsl_shadowFactor = shadowFactor;"];
  }
  return lines;
};

export const buildMaterialFragmentGlsl = (ctx: FragCompileContext): string => {
  const hook = resolveStageHook(ctx.material.hooks.fragmentNode, "glsl", "fragment");
  if (Option.isSome(hook.fullOverride)) {
    return hook.fullOverride.value;
  }
  const preLines = emitBaseAndMaskOverrides(ctx.material, "glsl");
  const litLines = glslLitBodyLines(ctx);
  const postLines = emitPostLightHookLines(ctx, "glsl");
  const retLines = buildGlslReturnLines(ctx);
  const { shadowLines, corpus } = assembleFragCorpus({
    preLines,
    litLines,
    postLines,
    retLines,
    hookStmts: hook.statements,
    hookLines: hook.inlineLines,
    makeShadowLines: (base) => glslShadowAliasLines(ctx, base),
  });
  return EffArray.join(
    [
      ...glslFragmentHeader(ctx, hasShaderIdent(corpus, "tsl_lightShadowMatrix")),
      GLSL_PBR_HELPERS,
      emitGlslToneAndSrgbChunk(ctx.toneMapping),
      "void main() {",
      ...glslFragAttrVaryingLocals(ctx.resources.varyings),
      ...emitReferencedAliases(corpus, "glsl", "fragment"),
      ...shadowLines,
      "  vec4 texSample = texture(uAlbedoMap, vUv);",
      "  vec3 texRgb = mix(vec3(1.0), texSample.rgb, uHasAlbedoMap);",
      "  float texAlpha = mix(1.0, texSample.a, uHasAlbedoMap);",
      "  float outAlpha = uOpacity * texAlpha;",
      "  vec3 baseColor = uBaseColor * texRgb;",
      ...preLines,
      "  if (uAlphaTest > 0.0 && outAlpha < uAlphaTest) { discard; }",
      ...litLines,
      ...postLines,
      ...hook.statements,
      ...hook.inlineLines,
      glslToneFinalLine(ctx.material),
      ...retLines,
      "}",
    ],
    "\n",
  );
};
