import { Array as EffArray, Option } from "effect";

import {
  finishWgslBody,
  wgslUserBindingHeader,
  wgslUserUniformLocals,
} from "./material-shader-slots.ts";
import type {
  FragCompileContext,
  PlacedVertexPlan,
  VertCompileContext,
} from "./material-shader-slots.ts";
import {
  wgslExtraVertInputs,
  wgslFragVaryingLocals,
  wgslVaryingAssignLines,
  wgslVaryingStructFields,
  wgslVertexAttrLocals,
} from "./material-tsl-aliases.ts";
import { resolveStageHook } from "./material-tsl-hooks.ts";
import { WGSL_DRAW_UNIFORM_HEADER, WGSL_MATERIAL_UNIFORM_STRUCT } from "./material-tsl-stmts.ts";
import { wgslShadingBindingLines } from "./shading-features.ts";
import { surfaceFragment } from "./surface-blocks.ts";
import { fullscreenLines, vertexFragment } from "./vertex-blocks.ts";

export { WGSL_MATERIAL_UNIFORM_STRUCT } from "./material-tsl-stmts.ts";

/** @hime5 effect-three.renderer.material-wgsl.vertex-builtins */
const WGSL_VERTEX_BUILTINS: readonly string[] = [
  "  @builtin(vertex_index) vertexIndex: u32,",
  "  @builtin(instance_index) instanceIndex: u32,",
];

const wgslVertexOutput = (resources: VertCompileContext["resources"]): readonly string[] => [
  "struct VertexOutput {",
  "  @builtin(position) position: vec4<f32>,",
  ...wgslVaryingStructFields(resources.varyings),
  "}",
];

/** @hime5 effect-three.renderer.material-wgsl.vertex-outputs */
const WGSL_VERTEX_OUTPUTS: readonly string[] = [
  "  var outVert: VertexOutput;",
  "  outVert.position = clipPos;",
  "  outVert.vWorldPos = worldPos.xyz;",
  "  outVert.vNormal = worldNormal;",
  "  outVert.vUv = mapUv;",
  "  outVert.vLocalPos = localPos;",
];

const buildWgslFullscreenVertex = (ctx: VertCompileContext): string =>
  EffArray.join(
    [
      ...WGSL_DRAW_UNIFORM_HEADER,
      "struct VertexInput {",
      ...WGSL_VERTEX_BUILTINS,
      "}",
      ...wgslVertexOutput(ctx.resources),
      "@vertex fn main(inVert: VertexInput) -> VertexOutput {",
      "  _ = uDraw.uCameraPos;",
      ...fullscreenLines("wgsl"),
      ...WGSL_VERTEX_OUTPUTS,
      "  return outVert;",
      "}",
    ],
    "\n",
  );

const wgslVertexHeader = (
  resources: VertCompileContext["resources"],
  hasInstanceMatrix: boolean,
): readonly string[] => [
  ...WGSL_DRAW_UNIFORM_HEADER,
  ...wgslUserBindingHeader(resources, "vertex"),
  "struct VertexInput {",
  ...WGSL_VERTEX_BUILTINS,
  "  @location(0) aPosition: vec3<f32>,",
  "  @location(1) aNormal: vec3<f32>,",
  "  @location(2) aUv: vec2<f32>,",
  ...wgslExtraVertInputs(resources.extraVertAttrs, hasInstanceMatrix),
  "}",
  ...wgslVertexOutput(resources),
];

export const buildPlacedVertexWgsl = (plan: PlacedVertexPlan): string => {
  const varyingLines = wgslVaryingAssignLines(plan.ctx.resources.varyings);
  const { corpus, lines } = vertexFragment(plan.ctx, "wgsl", {
    rawLines: plan.rawLines,
    varyingLines,
    isShadow: plan.isShadow,
  });
  const resources = plan.scope(corpus);
  const body = [
    "@vertex fn main(inVert: VertexInput) -> VertexOutput {",
    ...wgslUserUniformLocals(resources, "vertex", corpus),
    ...wgslVertexAttrLocals(resources.extraVertAttrs, corpus),
    ...lines,
    ...WGSL_VERTEX_OUTPUTS,
    ...varyingLines,
    "  return outVert;",
    "}",
  ];
  return EffArray.join(
    [
      ...wgslVertexHeader(resources, plan.ctx.hasInstanceMatrix),
      ...finishWgslBody(body, resources.userTextures),
    ],
    "\n",
  );
};

export const buildMaterialVertexWgsl = (ctx: VertCompileContext): string => {
  const hook = resolveStageHook(ctx.material.hooks.vertexNode, "wgsl", "vertex");
  if (Option.isSome(hook.fullOverride)) {
    return hook.fullOverride.value;
  }
  if (ctx.fullscreenQuad) {
    return buildWgslFullscreenVertex(ctx);
  }
  return buildPlacedVertexWgsl({
    ctx,
    rawLines: hook.inlineLines,
    isShadow: false,
    scope: () => ctx.resources,
  });
};

const wgslFragmentHeader = (ctx: FragCompileContext): readonly string[] => {
  const base: string[] = [
    ...WGSL_MATERIAL_UNIFORM_STRUCT,
    "struct LightUniforms {",
    `  lightPosType: array<vec4<f32>, ${String(ctx.lightLayout.capacity)}>,`,
    `  lightColorInt: array<vec4<f32>, ${String(ctx.lightLayout.capacity)}>,`,
    `  lightDirDecay: array<vec4<f32>, ${String(ctx.lightLayout.capacity)}>,`,
    `  lightSpotParams: array<vec4<f32>, ${String(ctx.lightLayout.capacity)}>,`,
    "}",
    "@group(0) @binding(1) var<uniform> uMaterial: MaterialUniforms;",
    "@group(0) @binding(2) var<uniform> uLights: LightUniforms;",
    "@group(0) @binding(3) var uAlbedoMap: texture_2d<f32>;",
    "@group(0) @binding(4) var uAlbedoMap_sampler: sampler;",
    ...wgslShadingBindingLines(ctx.material, ctx.lightLayout.hasArea),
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
      "  _ = uAlbedoMap;",
      "  _ = uAlbedoMap_sampler;",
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
