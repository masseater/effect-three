import { Array as EffArray, Option } from "effect";

import {
  finishGlslBody,
  glslExtraVertInputs,
  glslFragAttrVaryingLocals,
  glslVaryingDecls,
  glslVertVaryingAssignLines,
  resolveStageHook,
} from "#/renderer/material-hooks/index.ts";

import { glslClipDistances } from "./clip-distances.ts";
import { glslTopDownHelpers, glslUserBindingHeader } from "./material-shader-slots.ts";
import type {
  FragCompileContext,
  PlacedVertexPlan,
  VertCompileContext,
} from "./material-shader-slots.ts";
import { surfaceFragment } from "./surface-blocks.ts";
import { fullscreenLines, vertexFragment } from "./vertex-blocks.ts";
import type { WrittenOutput } from "./written-outputs.ts";

export { glslFragAttrVaryingLocals, glslVaryingDecls } from "#/renderer/material-hooks/index.ts";

const glslVertexHeader = (
  resources: VertCompileContext["resources"],
  { hasInstanceMatrix, material }: PlacedVertexPlan["ctx"],
): readonly string[] => [
  "#version 300 es",
  ...glslClipDistances(material).directives,
  "precision highp float;",
  "precision highp sampler2DArray;",
  "precision highp sampler2DShadow;",
  "layout(location = 0) in vec3 aPosition;",
  "layout(location = 1) in vec3 aNormal;",
  "layout(location = 2) in vec2 aUv;",
  ...glslExtraVertInputs(resources.extraVertAttrs, hasInstanceMatrix),
  "uniform mat4 uModelMatrix;",
  "uniform mat4 uViewProjMatrix;",
  "uniform mat3 uNormalMatrix;",
  "uniform mat4 uViewMatrix;",
  "uniform mat4 uProjMatrix;",
  "uniform mat4 uCameraWorldMatrix;",
  "uniform vec3 uCameraPos;",
  "uniform vec2 uDisplacement;",
  "uniform vec4 uPlacement;",
  "uniform vec4 uScreen;",
  ...glslClipDistances(material).outputs,
  ...glslUserBindingHeader(resources, "vertex"),
  ...glslVaryingDecls(resources.varyings, true),
];

/** @hime5 effect-three.renderer.material-glsl.vertex-outputs */
const GLSL_VERTEX_OUTPUTS: readonly string[] = [
  "  gl_PointSize = 1.0;",
  "  gl_Position = clipPos;",
  "  vWorldPos = worldPos.xyz;",
  "  vNormal = worldNormal;",
  "  vUv = mapUv;",
  "  vLocalPos = localPos;",
];

const buildGlslFullscreenVertex = (ctx: VertCompileContext): string =>
  EffArray.join(
    [
      "#version 300 es",
      "precision highp float;",
      ...glslVaryingDecls(ctx.resources.varyings, true),
      "void main() {",
      ...fullscreenLines("glsl"),
      ...GLSL_VERTEX_OUTPUTS,
      "}",
    ],
    "\n",
  );

export const buildPlacedVertexGlsl = (plan: PlacedVertexPlan): string => {
  const varyingLines = glslVertVaryingAssignLines(plan.ctx.resources.varyings);
  const { corpus, lines } = vertexFragment(plan.ctx, "glsl", {
    rawLines: plan.rawLines,
    varyingLines,
    isShadow: plan.isShadow,
  });
  return EffArray.join(
    [
      ...glslVertexHeader(plan.scope(corpus), plan.ctx),
      ...finishGlslBody(
        [
          "void main() {",
          ...lines,
          ...GLSL_VERTEX_OUTPUTS,
          ...glslClipDistances(plan.ctx.material).writes,
          ...varyingLines,
          "}",
        ],
        plan.ctx.resources.userTextures,
      ),
    ],
    "\n",
  );
};

export const buildMaterialVertexGlsl = (ctx: VertCompileContext): string => {
  const hook = resolveStageHook(ctx.material.hooks.vertexNode, "glsl", "vertex");
  if (Option.isSome(hook.fullOverride)) {
    return hook.fullOverride.value;
  }
  if (ctx.fullscreenQuad) {
    return buildGlslFullscreenVertex(ctx);
  }
  return buildPlacedVertexGlsl({
    ctx,
    rawLines: hook.inlineLines,
    isShadow: false,
    scope: () => ctx.resources,
  });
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
  ...glslTopDownHelpers({ name: "uAlbedoMap", kind: "2d" }),
  "uniform mat4 uModelMatrix;",
  "uniform mat3 uNormalMatrix;",
  "uniform vec3 uCameraPos;",
  "uniform float uNearPlane;",
  "uniform float uFarPlane;",
  "uniform vec2 uResolution;",
  "uniform mat4 uViewMatrix;",
  "uniform mat4 uProjMatrix;",
  "uniform mat4 uCameraWorldMatrix;",
  "uniform vec3 uAmbientColor;",
  "uniform vec3 uLightCounts;",
  "uniform vec4 uSpecular;",
  "uniform vec4 uSheen;",
  "uniform vec4 uFilm;",
  "uniform vec4 uLobes;",
  "uniform vec4 uMapScales;",
  "uniform vec4 uMapLevels;",
  "uniform vec4 uVolume;",
  "uniform vec4 uAttenuation;",
  "uniform vec4 uDash;",
  "uniform sampler2D uDfgLut;",
  ...glslTopDownHelpers({ name: "uDfgLut", kind: "2d" }),
  "uniform sampler2D uAreaTable;",
  ...glslTopDownHelpers({ name: "uAreaTable", kind: "2d" }),
  "uniform samplerCube uEnvMap;",
  "uniform vec4 uEnvironment;",
  "uniform mat4 uEnvRotation;",
];

const glslLightUniforms = (maxLights: number): readonly string[] => [
  "struct LightUniforms {",
  `  vec4 lightPosType[${String(maxLights)}];`,
  `  vec4 lightColorInt[${String(maxLights)}];`,
  `  vec4 lightDirDecay[${String(maxLights)}];`,
  `  vec4 lightSpotParams[${String(maxLights)}];`,
  "};",
  "uniform LightUniforms uLights;",
];

const glslFragmentHeader = (ctx: FragCompileContext): readonly string[] => {
  const base: string[] = [
    "#version 300 es",
    "precision highp float;",
    "precision highp sampler2DArray;",
    "precision highp sampler2DShadow;",
    ...glslVaryingDecls(ctx.resources.varyings, false),
    ...glslLightUniforms(ctx.lightLayout.capacity),
    ...GLSL_FRAG_BASE_UNIFORMS,
    ...glslUserBindingHeader(ctx.resources, "fragment"),
    ...EffArray.map(
      (_output: WrittenOutput, index: number) =>
        `layout(location = ${String(index)}) out vec4 fragColor${String(index)};`,
    )(ctx.outputs),
  ];
  return base;
};

const glslReturnLines = (ctx: FragCompileContext): readonly string[] => {
  const lines = EffArray.map(
    ({ variable }: WrittenOutput, index: number) => `  fragColor${String(index)} = ${variable};`,
  )(ctx.outputs);
  if (Option.isSome(ctx.material.hooks.depthNode)) {
    lines.push("  gl_FragDepth = outDepth;");
  }
  return lines;
};

export const buildMaterialFragmentGlsl = (ctx: FragCompileContext): string => {
  const hook = resolveStageHook(ctx.material.hooks.fragmentNode, "glsl", "fragment");
  if (Option.isSome(hook.fullOverride)) {
    return hook.fullOverride.value;
  }
  return EffArray.join(
    finishGlslBody(
      [
        ...glslFragmentHeader(ctx),
        "void main() {",
        ...glslFragAttrVaryingLocals(ctx.resources.varyings),
        ...surfaceFragment(ctx, "glsl", hook.inlineLines).lines,
        ...glslReturnLines(ctx),
        "}",
      ],
      ctx.resources.userTextures,
    ),
    "\n",
  );
};
