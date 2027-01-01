import { Array as EffArray, Option } from "effect";

import {
  emitSetupPosViewLines,
  emitVertexSlotLines,
  glslTopDownHelpers,
  glslUserBindingHeader,
  syncMutatedVertLocals,
} from "./material-shader-slots.ts";
import type { FragCompileContext, VertCompileContext } from "./material-shader-slots.ts";
import { emitReferencedAliases } from "./material-tsl-aliases.ts";
import { resolveStageHook } from "./material-tsl-hooks.ts";
import { emitVertPostPositionUpdates } from "./material-tsl-light-bindings.ts";
import {
  declareLocalsOnce,
  glslExtraVertInputs,
  glslFragAttrVaryingLocals,
  glslModelMatLines,
  glslVaryingDecls,
  glslVertVaryingAssignLines,
} from "./material-tsl-stmts.ts";
import { surfaceFragment } from "./surface-blocks.ts";

export {
  glslExtraVertInputs,
  glslFragAttrVaryingLocals,
  glslModelMatLines,
  glslVaryingDecls,
  glslVertVaryingAssignLines,
} from "./material-tsl-stmts.ts";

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
  ...glslTopDownHelpers({ name: "uDfgLut", kind: "2d" }),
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
    ...glslLightUniforms(ctx.maxLights),
    ...GLSL_FRAG_BASE_UNIFORMS,
    ...glslUserBindingHeader(ctx.resources, "fragment"),
    "layout(location = 0) out vec4 fragColor;",
  ];
  if (ctx.hasMrtNormal) {
    base.push("layout(location = 1) out vec4 fragNormal;");
  }
  return base;
};

const glslReturnLines = (hasMrtNormal: boolean): readonly string[] => {
  if (hasMrtNormal) {
    return ["  fragColor = outColor;", "  fragNormal = outNormal;"];
  }
  return ["  fragColor = outColor;"];
};

export const buildMaterialFragmentGlsl = (ctx: FragCompileContext): string => {
  const hook = resolveStageHook(ctx.material.hooks.fragmentNode, "glsl", "fragment");
  if (Option.isSome(hook.fullOverride)) {
    return hook.fullOverride.value;
  }
  return EffArray.join(
    declareLocalsOnce([
      ...glslFragmentHeader(ctx),
      "void main() {",
      ...glslFragAttrVaryingLocals(ctx.resources.varyings),
      ...surfaceFragment(ctx, "glsl", hook.inlineLines).lines,
      ...glslReturnLines(ctx.hasMrtNormal),
      "}",
    ]),
    "\n",
  );
};
