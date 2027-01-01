import { Array as EffArray, Option } from "effect";

import {
  emitSetupPosViewLines,
  emitVertexSlotLines,
  finishWgslBody,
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
import { resolveStageHook } from "./material-tsl-hooks.ts";
import { emitVertPostPositionUpdates } from "./material-tsl-light-bindings.ts";
import { WGSL_DRAW_UNIFORM_HEADER, WGSL_MATERIAL_UNIFORM_STRUCT } from "./material-tsl-stmts.ts";
import { wgslShadingBindingLines } from "./shading-features.ts";
import { surfaceFragment } from "./surface-blocks.ts";

export { WGSL_DRAW_UNIFORM_HEADER, WGSL_MATERIAL_UNIFORM_STRUCT } from "./material-tsl-stmts.ts";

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
      "  var pos = vec2<f32>(-1.0, 3.0);",
      "  if (vid == 1u) { pos = vec2<f32>(-1.0, -1.0); }",
      "  if (vid == 2u) { pos = vec2<f32>(3.0, -1.0); }",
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
  return finishWgslBody(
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
    "@group(0) @binding(4) var uAlbedoMap_sampler: sampler;",
    ...wgslShadingBindingLines(ctx.material),
    ...wgslUserBindingHeader(ctx.resources, "fragment"),
    "struct FragmentInput {",
    "  @builtin(position) fragCoord: vec4<f32>,",
    "  @builtin(front_facing) isFront: bool,",
    ...wgslVaryingStructFields(ctx.resources.varyings),
    "}",
  ];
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

const wgslReturnLine = (hasMrtNormal: boolean): string => {
  if (hasMrtNormal) {
    return "  return FragOut(outColor, outNormal);";
  }
  return "  return outColor;";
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
  const { corpus, lines } = surfaceFragment(ctx, "wgsl", hook.inlineLines);
  const body = finishWgslBody(
    [
      `@fragment fn main(inFrag: FragmentInput) -> ${wgslFragReturnType(ctx.hasMrtNormal)} {`,
      "  _ = uLights.lightPosType[0];",
      ...wgslFragVaryingLocals(ctx.resources.varyings),
      ...wgslUserUniformLocals(ctx.resources, "fragment", corpus),
      ...lines,
      wgslReturnLine(ctx.hasMrtNormal),
      "}",
    ],
    ctx.resources.userTextures,
  );
  return EffArray.join([...wgslFragmentHeader(ctx), ...body], "\n");
};
