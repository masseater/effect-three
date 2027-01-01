import { Array as EffArray, Option } from "effect";

import type { MaterialDescriptor } from "#/types.ts";

import {
  emitMaterialLitLines,
  emitMaterialShadingFunctions,
  surfaceNormalLines,
  wgslDfgBindingLines,
} from "./material-lit-lines.ts";
import { emitWgslToneAndSrgbChunk } from "./material-shader-chunks.ts";
import {
  emitBaseAndMaskOverrides,
  emitPostLightHookLines,
  emitSetupPosViewLines,
  emitVertexSlotLines,
  rewriteWgslDepthSamples,
  syncMutatedVertLocals,
  wgslUserBindingHeader,
  wgslUserUniformLocals,
} from "./material-shader-slots.ts";
import type { FragCompileContext, VertCompileContext } from "./material-shader-slots.ts";
import {
  emitReferencedAliases,
  hasShaderIdent,
  wgslExtraVertInputs,
  wgslFragVaryingLocals,
  wgslVaryingAssignLines,
  wgslVaryingStructFields,
  wgslVertexAttrLocals,
} from "./material-tsl-aliases.ts";
import { compileHookInput, extractMrtNormalHook, resolveStageHook } from "./material-tsl-hooks.ts";
import { emitVertPostPositionUpdates } from "./material-tsl-light-bindings.ts";
import {
  WGSL_DRAW_UNIFORM_HEADER,
  WGSL_MATERIAL_UNIFORM_STRUCT,
  WGSL_SHADOW_HELPER,
  assembleFragCorpus,
} from "./material-tsl-stmts.ts";

export { WGSL_DRAW_UNIFORM_HEADER, WGSL_MATERIAL_UNIFORM_STRUCT } from "./material-tsl-stmts.ts";

/** @hime5 effect-three.renderer.material-wgsl.albedo-preamble */
const WGSL_FRAG_ALBEDO_PREAMBLE: readonly string[] = [
  "  let texSample = textureSample(uAlbedoMap, uAlbedoSampler, vUv);",
  "  let texRgb = mix(vec3<f32>(1.0), texSample.xyz, uMaterial.uRenderParams.z);",
  "  let texAlpha = mix(1.0, texSample.w, uMaterial.uRenderParams.z);",
  "  var outAlpha = uMaterial.uBaseColor.w * texAlpha;",
  "  var baseColor = uMaterial.uBaseColor.xyz * texRgb;",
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
      ...emitVertPostPositionUpdates(corpus, "wgsl"),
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

const wgslShadowFactorLines = (
  ctx: FragCompileContext,
  needsShadowFactor: boolean,
): readonly string[] => {
  if (!ctx.hasShadowMap) {
    if (needsShadowFactor) {
      return ["  let shadowFactor = 1.0;"];
    }
    return [];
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
    ...wgslDfgBindingLines(ctx.material),
  ];
  if (ctx.hasShadowMap) {
    base.push(...WGSL_SHADOW_HELPER);
  }
  base.push(
    ...wgslUserBindingHeader(ctx.resources, "fragment"),
    "struct FragmentInput {",
    "  @builtin(position) fragCoord: vec4<f32>,",
    "  @builtin(front_facing) isFront: bool,",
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

const wgslShadowAliasLines = (ctx: FragCompileContext, baseCorpus: string): readonly string[] => {
  const needsAlias = hasShaderIdent(baseCorpus, "tsl_shadowFactor");
  const needsFactor = needsAlias || hasShaderIdent(baseCorpus, "shadowFactor");
  const lines = wgslShadowFactorLines(ctx, needsFactor);
  if (needsAlias) {
    return [...lines, "  let tsl_shadowFactor = shadowFactor;"];
  }
  if (ctx.hasShadowMap && !needsFactor) {
    return [...lines, "  _ = shadowFactor;"];
  }
  return lines;
};

export const buildMaterialFragmentWgsl = (ctx: FragCompileContext): string => {
  const hook = resolveStageHook(ctx.material.hooks.fragmentNode, "wgsl", "fragment");
  if (Option.isSome(hook.fullOverride)) {
    return hook.fullOverride.value;
  }
  const preLines = emitBaseAndMaskOverrides(ctx.material, "wgsl");
  const litLines = emitMaterialLitLines(ctx, "wgsl");
  const postLines = emitPostLightHookLines(ctx, "wgsl");
  const retLines = buildWgslReturnLines(ctx);
  const { shadowLines, corpus } = assembleFragCorpus({
    preLines,
    litLines,
    postLines,
    retLines,
    hookStmts: hook.statements,
    hookLines: hook.inlineLines,
    makeShadowLines: (base) => wgslShadowAliasLines(ctx, base),
  });
  const body = rewriteWgslDepthSamples(
    [
      `@fragment fn main(inFrag: FragmentInput) -> ${wgslFragReturnType(ctx.hasMrtNormal)} {`,
      "  _ = uLights.lightPosType[0];",
      ...wgslFragVaryingLocals(ctx.resources.varyings),
      ...surfaceNormalLines(ctx.material, "wgsl"),
      ...wgslUserUniformLocals(ctx.resources, "fragment", corpus),
      ...emitReferencedAliases(corpus, "wgsl", "fragment"),
      ...shadowLines,
      ...WGSL_FRAG_ALBEDO_PREAMBLE,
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
      ...emitMaterialShadingFunctions(ctx.material, "wgsl"),
      emitWgslToneAndSrgbChunk(ctx.toneMapping),
      ...body,
    ],
    "\n",
  );
};
