import { Array as EffArray, Option } from "effect";

import { wgslShadingBindingLines } from "#/renderer/lighting/index.ts";
import {
  WGSL_DRAW_UNIFORM_HEADER,
  WGSL_MATERIAL_UNIFORM_STRUCT,
  resolveStageHook,
  wgslDrawHeader,
} from "#/renderer/material-hooks/index.ts";

import { wgslClipDistances } from "./clip-distances.ts";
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
import { surfaceFragment } from "./surface-blocks.ts";
import { fullscreenLines, vertexFragment } from "./vertex-blocks.ts";

export { WGSL_MATERIAL_UNIFORM_STRUCT, wgslDrawHeader } from "#/renderer/material-hooks/index.ts";

/** @hime5 effect-three.renderer.material-wgsl.vertex-builtins */
const WGSL_VERTEX_BUILTINS: readonly string[] = [
  "  @builtin(vertex_index) vertexIndex: u32,",
  "  @builtin(instance_index) instanceIndex: u32,",
];

const wgslVertexOutput = (
  resources: VertCompileContext["resources"],
  outputs: readonly string[] = [],
): readonly string[] => [
  "struct VertexOutput {",
  "  @builtin(position) position: vec4<f32>,",
  ...outputs,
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
  { hasInstanceMatrix, material }: PlacedVertexPlan["ctx"],
): readonly string[] => [
  ...wgslClipDistances(material).directives,
  ...WGSL_DRAW_UNIFORM_HEADER,
  ...wgslUserBindingHeader(resources, "vertex"),
  "struct VertexInput {",
  ...WGSL_VERTEX_BUILTINS,
  "  @location(0) aPosition: vec3<f32>,",
  "  @location(1) aNormal: vec3<f32>,",
  "  @location(2) aUv: vec2<f32>,",
  ...wgslExtraVertInputs(resources.extraVertAttrs, hasInstanceMatrix),
  "}",
  ...wgslVertexOutput(resources, wgslClipDistances(material).outputs),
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
    ...wgslClipDistances(plan.ctx.material).writes,
    ...varyingLines,
    "  return outVert;",
    "}",
  ];
  return EffArray.join(
    [...wgslVertexHeader(resources, plan.ctx), ...finishWgslBody(body, resources.userTextures)],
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

/** @hime5 effect-three.renderer.material-wgsl.fragment-output */
interface FragmentOutput {
  readonly field: string;
  readonly value: string;
}

/** @hime5 effect-three.renderer.material-wgsl.fragment-outputs */
const FRAGMENT_OUTPUTS = {
  color: { field: "@location(0) color: vec4<f32>", value: "outColor" },
  normal: { field: "@location(1) normal: vec4<f32>", value: "outNormal" },
  depth: { field: "@builtin(frag_depth) depth: f32", value: "outDepth" },
} as const satisfies Readonly<Record<string, FragmentOutput>>;

const fragmentOutputs = (ctx: FragCompileContext): readonly FragmentOutput[] => {
  const outputs: FragmentOutput[] = [FRAGMENT_OUTPUTS.color];
  if (ctx.hasMrtNormal) {
    outputs.push(FRAGMENT_OUTPUTS.normal);
  }
  if (Option.isSome(ctx.material.hooks.depthNode)) {
    outputs.push(FRAGMENT_OUTPUTS.depth);
  }
  return outputs;
};

const wgslReturnLine = (ctx: FragCompileContext): string => {
  const values = EffArray.map(({ value }: FragmentOutput) => value)(fragmentOutputs(ctx));
  return `  return FragOut(${EffArray.join(values, ", ")});`;
};

const wgslFragmentHeader = (ctx: FragCompileContext): readonly string[] => {
  const outputs = EffArray.map(({ field }: FragmentOutput) => `  ${field},`)(fragmentOutputs(ctx));
  return [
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
    "struct FragOut {",
    ...outputs,
    "}",
  ];
};

export const buildMaterialFragmentWgsl = (ctx: FragCompileContext): string => {
  const hook = resolveStageHook(ctx.material.hooks.fragmentNode, "wgsl", "fragment");
  if (Option.isSome(hook.fullOverride)) {
    return hook.fullOverride.value;
  }
  const { corpus, lines } = surfaceFragment(ctx, "wgsl", hook.inlineLines);
  const body = finishWgslBody(
    [
      "@fragment fn main(inFrag: FragmentInput) -> FragOut {",
      "  _ = uLights.lightPosType[0];",
      "  _ = uAlbedoMap;",
      "  _ = uAlbedoMap_sampler;",
      ...wgslFragVaryingLocals(ctx.resources.varyings),
      ...wgslUserUniformLocals(ctx.resources, "fragment", corpus),
      ...lines,
      wgslReturnLine(ctx),
      "}",
    ],
    ctx.resources.userTextures,
  );
  return EffArray.join([...wgslDrawHeader(body), ...wgslFragmentHeader(ctx), ...body], "\n");
};
