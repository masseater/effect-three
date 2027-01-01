import { Array as EffArray, Option, Record as EffRecord } from "effect";

import { emitGlslToneAndSrgbChunk } from "#/output-color/index.ts";
import type { MaterialDescriptor } from "#/types.ts";

import {
  boundNormalLines,
  diffuseColorAlias,
  emitMaterialShadingFunctions,
  emitSurfaceLines,
} from "./material-lit-lines.ts";
import {
  emitSetupPosViewLines,
  emitVertexSlotLines,
  glslUserBindingHeader,
  syncMutatedVertLocals,
} from "./material-shader-slots.ts";
import type { FragCompileContext, VertCompileContext } from "./material-shader-slots.ts";
import { emitReferencedAliases, hasShaderIdent } from "./material-tsl-aliases.ts";
import { compileHookInput, extractMrtNormalHook, resolveStageHook } from "./material-tsl-hooks.ts";
import { emitVertPostPositionUpdates } from "./material-tsl-light-bindings.ts";
import {
  assembleFragCorpus,
  declareLocalsOnce,
  glslExtraVertInputs,
  glslFragAttrVaryingLocals,
  glslModelMatLines,
  glslVaryingDecls,
  glslVertVaryingAssignLines,
} from "./material-tsl-stmts.ts";
import { surfaceNormalLines } from "./shading-dialect.ts";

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
      "  vec2 pos = vec2(-1.0, 3.0);",
      "  if (gl_VertexID == 1) { pos = vec2(-1.0, -1.0); }",
      "  if (gl_VertexID == 2) { pos = vec2(3.0, -1.0); }",
      "  gl_Position = vec4(pos, 0.0, 1.0);",
      "  vWorldPos = vec3(pos, 0.0);",
      "  vNormal = vec3(0.0, 0.0, 1.0);",
      "  vUv = vec2(pos.x * 0.5 + 0.5, 0.5 - pos.y * 0.5);",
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
  return declareLocalsOnce([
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
  ]);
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
  "uniform float uTopDown_uAlbedoMap;",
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
  "uniform vec4 uSpecular;",
  "uniform vec4 uSheen;",
  "uniform vec4 uFilm;",
  "uniform vec4 uLobes;",
  "uniform sampler2D uDfgLut;",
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

/** @hime5 effect-three.renderer.material-glsl-builder.albedo-preamble */
const GLSL_FRAG_ALBEDO_PREAMBLE: readonly string[] = [
  "  vec4 texSample = texture(uAlbedoMap, vec2(vUv.x, mix(vUv.y, 1.0 - vUv.y, uTopDown_uAlbedoMap)));",
  "  vec3 texRgb = mix(vec3(1.0), texSample.rgb, uHasAlbedoMap);",
  "  float texAlpha = mix(1.0, texSample.a, uHasAlbedoMap);",
  "  float outAlpha = uOpacity * texAlpha;",
  "  vec3 baseColor = uBaseColor * texRgb;",
];

export const buildMaterialFragmentGlsl = (ctx: FragCompileContext): string => {
  const hook = resolveStageHook(ctx.material.hooks.fragmentNode, "glsl", "fragment");
  if (Option.isSome(hook.fullOverride)) {
    return hook.fullOverride.value;
  }
  const surface = emitSurfaceLines(ctx, "glsl");
  const retLines = buildGlslReturnLines(ctx);
  const { shadowLines, corpus } = assembleFragCorpus(
    [...EffRecord.values(surface), hook.statements, hook.inlineLines, retLines],
    (base) => glslShadowAliasLines(ctx, base),
  );
  const needsLightMatrix = hasShaderIdent(corpus, "tsl_lightShadowMatrix");
  return EffArray.join(
    declareLocalsOnce([
      ...glslFragmentHeader(ctx, needsLightMatrix),
      ...emitMaterialShadingFunctions(ctx.material, "glsl"),
      emitGlslToneAndSrgbChunk(ctx.toneMapping),
      "void main() {",
      ...glslFragAttrVaryingLocals(ctx.resources.varyings),
      ...surfaceNormalLines(ctx.material, "glsl"),
      ...emitReferencedAliases(corpus, "glsl", "fragment"),
      ...shadowLines,
      ...boundNormalLines(ctx.material, "glsl", corpus),
      ...GLSL_FRAG_ALBEDO_PREAMBLE,
      ...surface.base,
      "  if (uAlphaTest > 0.0 && outAlpha < uAlphaTest) { discard; }",
      ...diffuseColorAlias("glsl", corpus),
      ...surface.lit,
      ...surface.post,
      ...hook.statements,
      ...hook.inlineLines,
      glslToneFinalLine(ctx.material),
      ...retLines,
      "}",
    ]),
    "\n",
  );
};
