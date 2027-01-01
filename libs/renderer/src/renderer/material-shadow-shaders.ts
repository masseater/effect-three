import { Array as EffArray, Option, Predicate, String as EffString } from "effect";

import type { CoordinateSystemKind, MaterialDescriptor } from "#/types.ts";

import {
  glslExtraVertInputs,
  glslFragAttrVaryingLocals,
  glslModelMatLines,
  glslVaryingDecls,
  glslVertVaryingAssignLines,
} from "./material-glsl-builder.ts";
import {
  emitVertexSlotLines,
  glslUserBindingHeader,
  declareLocalsOnce,
  finishWgslBody,
  syncMutatedVertLocals,
  wgslUserBindingHeader,
  wgslUserUniformLocals,
} from "./material-shader-slots.ts";
import {
  emitReferencedAliases,
  emptyMaterialTslResources,
  wgslExtraVertInputs,
  wgslFragVaryingLocals,
  wgslVaryingAssignLines,
  wgslVaryingStructFields,
  wgslVertexAttrLocals,
} from "./material-tsl-aliases.ts";
import type { MaterialTslResources } from "./material-tsl-aliases.ts";
import { compileHookInput, isAstNode } from "./material-tsl-hooks.ts";
import type { ShaderDialect, TslAstParam, UserTextureKind } from "./material-tsl-hooks.ts";
import { emitVertPostPositionUpdates } from "./material-tsl-light-bindings.ts";
import {
  WGSL_DRAW_UNIFORM_HEADER,
  WGSL_MATERIAL_UNIFORM_STRUCT,
  wgslModelMatLines,
} from "./material-wgsl-builder.ts";
import type { ExtraVertexAttribute } from "./vertex-layout.ts";

/** @hime5 effect-three.renderer.material-shadow.compiled */
export interface CompiledShadowShaders {
  readonly shadowVertexWgsl: string;
  readonly shadowFragmentWgsl: string;
  readonly shadowVertexGlsl: string;
  readonly shadowFragmentGlsl: string;
}

/** @hime5 effect-three.renderer.material-shadow.plan */
export interface ShadowShaderCompilePlan {
  readonly material: MaterialDescriptor;
  readonly coord: CoordinateSystemKind;
  readonly hasInstanceMatrix: boolean;
  readonly resources: MaterialTslResources;
}

/** @hime5 effect-three.renderer.material-shadow.child-keys */
const AST_CHILD_KEYS: readonly string[] = [
  "left",
  "right",
  "arg",
  "first",
  "second",
  "third",
  "cond",
  "whenTrue",
  "whenFalse",
  "target",
  "index",
  "value",
  "uv",
  "lod",
  "layer",
  "dir",
  "coord",
  "ref",
  "ddx",
  "ddy",
];

/** @hime5 effect-three.renderer.material-shadow.simple-tex-ops */
const SIMPLE_TEX_OP_TABLE: Readonly<
  Record<string, Readonly<{ kind: UserTextureKind; needsSampler: boolean }>>
> = {
  texture: { kind: "2d", needsSampler: true },
  "texture-grad": { kind: "2d", needsSampler: true },
  "texture-gather": { kind: "2d", needsSampler: true },
  "texture-array": { kind: "2d-array", needsSampler: true },
  "texture-cube": { kind: "cube", needsSampler: true },
  "texture-load": { kind: "2d", needsSampler: false },
};

/** @hime5 effect-three.renderer.material-shadow.desc-fn */
interface DescriptorProvider {
  readonly toDescriptor: () => unknown;
}

const isDescriptorProvider = (val: unknown): val is DescriptorProvider =>
  Predicate.isObject(val) && Predicate.isFunction(val["toDescriptor"]);

const isDepthFormatStr = (fmt: string): boolean =>
  fmt === "depth16unorm" || fmt === "depth24plus" || fmt === "depth32float";

export const checkTextureValueIsDepth = (raw: unknown): boolean => {
  if (!Predicate.isObject(raw)) {
    return false;
  }
  if ("format" in raw && Predicate.isString(raw["format"])) {
    return isDepthFormatStr(raw["format"]);
  }
  if (isDescriptorProvider(raw)) {
    const desc = raw.toDescriptor();
    if (Predicate.isObject(desc) && "format" in desc && Predicate.isString(desc["format"])) {
      return isDepthFormatStr(desc["format"]);
    }
  }
  return false;
};

const listChildArrays = (ast: TslAstParam): readonly TslAstParam[] => {
  if ("parts" in ast) {
    return ast.parts;
  }
  if ("args" in ast) {
    return ast.args;
  }
  return [];
};

export const childAstNodes = (ast: TslAstParam): readonly TslAstParam[] => {
  const out: TslAstParam[] = [];
  const rec: Readonly<Record<string, unknown>> = ast;
  for (const key of AST_CHILD_KEYS) {
    const candidate = rec[key];
    if (isAstNode(candidate)) {
      out.push(candidate);
    }
  }
  out.push(...listChildArrays(ast));
  return out;
};

const resolveTexLevelKind = (
  ast: Extract<TslAstParam, { readonly op: "texture-level" }>,
): UserTextureKind => {
  if (ast.isCube === true) {
    return "cube";
  }
  if (Predicate.isNotUndefined(ast.layer)) {
    return "2d-array";
  }
  return "2d";
};

const resolveCompareKind = (
  ast: Extract<TslAstParam, { readonly op: "texture-compare" }>,
): UserTextureKind => {
  if (ast.isCube === true) {
    return "cube-compare";
  }
  return "depth-compare";
};

const resolveSpecialTexOpKind = (
  ast: TslAstParam,
): Option.Option<Readonly<{ name: string; kind: UserTextureKind; needsSampler: boolean }>> => {
  if (ast.op === "texture-level") {
    return Option.some({ name: ast.name, kind: resolveTexLevelKind(ast), needsSampler: true });
  }
  if (ast.op === "texture-compare") {
    return Option.some({ name: ast.name, kind: resolveCompareKind(ast), needsSampler: true });
  }
  if (ast.op === "texture-size") {
    let kind: UserTextureKind = "2d";
    if (ast.isStorage === true) {
      kind = "storage";
    }
    return Option.some({ name: ast.name, kind, needsSampler: false });
  }
  return Option.none();
};

export const resolveTexOpKind = (
  ast: TslAstParam,
): Option.Option<Readonly<{ name: string; kind: UserTextureKind; needsSampler: boolean }>> => {
  const simple = SIMPLE_TEX_OP_TABLE[ast.op];
  if (Predicate.isNotUndefined(simple) && "name" in ast) {
    return Option.some({ name: ast.name, ...simple });
  }
  return resolveSpecialTexOpKind(ast);
};

const shadowMaskHook = (
  material: MaterialDescriptor,
  dialect: ShaderDialect,
): Option.Option<Readonly<{ statements: readonly string[]; code: string }>> => {
  const override = compileHookInput(material.hooks.maskShadowNode, dialect);
  if (Option.isSome(override)) {
    return Option.some({ statements: override.value.statements, code: override.value.code });
  }
  const baseMask = compileHookInput(material.hooks.maskNode, dialect);
  if (Option.isSome(baseMask)) {
    return Option.some({ statements: baseMask.value.statements, code: baseMask.value.code });
  }
  return Option.none();
};

const filterStageResources = (
  resources: MaterialTslResources,
  corpus: string,
): MaterialTslResources => {
  let hasUniform = false;
  for (const entry of resources.userUniforms) {
    if (EffString.includes(entry.name)(corpus)) {
      hasUniform = true;
    }
  }
  const activeTexs = new Set<string>();
  for (const tex of resources.userTextures) {
    if (EffString.includes(tex.name)(corpus)) {
      activeTexs.add(tex.name);
    }
  }
  return {
    ...resources,
    vertHasUniforms: hasUniform,
    fragHasUniforms: hasUniform,
    vertTexNames: activeTexs,
    fragTexNames: activeTexs,
  };
};

const emitShadowVertLines = (
  material: MaterialDescriptor,
  dialect: ShaderDialect,
  coord: CoordinateSystemKind,
): readonly string[] => {
  const castPos = compileHookInput(material.hooks.castShadowPositionNode, dialect);
  if (Option.isSome(castPos)) {
    const lines = [...castPos.value.statements];
    if (castPos.value.code !== "" && castPos.value.code !== "0.0") {
      lines.push(`  localPos = ${castPos.value.code};`);
    }
    return lines;
  }
  return emitVertexSlotLines(material, dialect, coord);
};

const formatCastShadowLine = (code: string, dialect: ShaderDialect): string => {
  if (dialect === "wgsl") {
    return `  let _shadowCustom = ${code};`;
  }
  return `  vec4 _shadowCustom = vec4(${code});`;
};

const emitShadowFragLines = (
  material: MaterialDescriptor,
  dialect: ShaderDialect,
): readonly string[] => {
  const mask = shadowMaskHook(material, dialect);
  const cast = compileHookInput(material.hooks.castShadowNode, dialect);
  const lines: string[] = [];
  if (Option.isSome(mask)) {
    lines.push(...mask.value.statements, `  if (!(${mask.value.code})) { discard; }`);
  }
  if (Option.isSome(cast)) {
    lines.push(...cast.value.statements, formatCastShadowLine(cast.value.code, dialect));
  }
  return lines;
};

const buildShadowVertexWgsl = (plan: ShadowShaderCompilePlan): string => {
  const bodyLines = emitShadowVertLines(plan.material, "wgsl", plan.coord);
  const varyAssign = wgslVaryingAssignLines(plan.resources.varyings);
  const corpus = EffArray.join([...bodyLines, ...varyAssign], "\n");
  const scopedRes = filterStageResources(plan.resources, corpus);
  const body = finishWgslBody(
    [
      "@vertex fn main(inVert: VertexInput) -> VertexOutput {",
      ...wgslModelMatLines(plan.hasInstanceMatrix),
      ...wgslUserUniformLocals(scopedRes, "vertex", corpus),
      ...wgslVertexAttrLocals(plan.resources.extraVertAttrs, corpus),
      ...emitReferencedAliases(corpus, "wgsl", "vertex"),
      "  var localPos = inVert.aPosition;",
      "  var localNorm = inVert.aNormal;",
      ...bodyLines,
      ...syncMutatedVertLocals(bodyLines),
      "  let worldPos = modelMat * vec4<f32>(localPos, 1.0);",
      ...emitVertPostPositionUpdates(corpus, "wgsl"),
      "  var outVert: VertexOutput;",
      "  outVert.position = uDraw.uViewProjMatrix * worldPos;",
      "  outVert.vWorldPos = worldPos.xyz;",
      "  outVert.vNormal = normalize(vertNormMat * localNorm);",
      "  outVert.vUv = inVert.aUv;",
      "  outVert.vLocalPos = localPos;",
      ...varyAssign,
      "  return outVert;",
      "}",
    ],
    scopedRes.userTextures,
  );
  return EffArray.join(
    [
      ...WGSL_DRAW_UNIFORM_HEADER,
      ...wgslUserBindingHeader(scopedRes, "vertex"),
      "struct VertexInput {",
      "  @location(0) aPosition: vec3<f32>,",
      "  @location(1) aNormal: vec3<f32>,",
      "  @location(2) aUv: vec2<f32>,",
      ...wgslExtraVertInputs(plan.resources.extraVertAttrs, plan.hasInstanceMatrix),
      "}",
      "struct VertexOutput {",
      "  @builtin(position) position: vec4<f32>,",
      ...wgslVaryingStructFields(plan.resources.varyings),
      "}",
      ...body,
    ],
    "\n",
  );
};

const buildShadowVertexGlsl = (plan: ShadowShaderCompilePlan): string => {
  const bodyLines = emitShadowVertLines(plan.material, "glsl", plan.coord);
  const varyAssign = glslVertVaryingAssignLines(plan.resources.varyings);
  const corpus = EffArray.join([...bodyLines, ...varyAssign], "\n");
  const scopedRes = filterStageResources(plan.resources, corpus);
  return EffArray.join(
    declareLocalsOnce([
      "#version 300 es",
      "precision highp float;",
      "layout(location = 0) in vec3 aPosition;",
      "layout(location = 1) in vec3 aNormal;",
      "layout(location = 2) in vec2 aUv;",
      ...glslExtraVertInputs(plan.resources.extraVertAttrs, plan.hasInstanceMatrix),
      "uniform mat4 uModelMatrix;",
      "uniform mat4 uViewProjMatrix;",
      "uniform mat3 uNormalMatrix;",
      "uniform mat4 uViewMatrix;",
      "uniform mat4 uProjMatrix;",
      "uniform mat4 uCameraWorldMatrix;",
      "uniform vec3 uCameraPos;",
      ...glslUserBindingHeader(scopedRes, "vertex"),
      ...glslVaryingDecls(plan.resources.varyings, true),
      "void main() {",
      ...glslModelMatLines(plan.hasInstanceMatrix),
      ...emitReferencedAliases(corpus, "glsl", "vertex"),
      "  vec3 localPos = aPosition;",
      "  vec3 localNorm = aNormal;",
      ...bodyLines,
      ...syncMutatedVertLocals(bodyLines),
      "  vec4 worldPos = modelMat * vec4(localPos, 1.0);",
      ...emitVertPostPositionUpdates(corpus, "glsl"),
      "  vWorldPos = worldPos.xyz;",
      "  vNormal = normalize(vertNormMat * localNorm);",
      "  vUv = aUv;",
      "  vLocalPos = localPos;",
      ...varyAssign,
      "  gl_Position = uViewProjMatrix * worldPos;",
      "}",
    ]),
    "\n",
  );
};

const buildShadowFragmentWgsl = (plan: ShadowShaderCompilePlan): string => {
  const lines = emitShadowFragLines(plan.material, "wgsl");
  const corpus = EffArray.join(lines, "\n");
  const scopedRes = filterStageResources(plan.resources, corpus);
  const body = finishWgslBody(
    [
      "@fragment fn main(inFrag: FragmentInput) {",
      "  _ = uMaterial.uRenderParams;",
      ...wgslFragVaryingLocals(plan.resources.varyings),
      ...wgslUserUniformLocals(scopedRes, "fragment", corpus),
      ...emitReferencedAliases(corpus, "wgsl", "fragment"),
      ...lines,
      "}",
    ],
    scopedRes.userTextures,
  );
  return EffArray.join(
    [
      ...WGSL_MATERIAL_UNIFORM_STRUCT,
      "@group(0) @binding(1) var<uniform> uMaterial: MaterialUniforms;",
      ...wgslUserBindingHeader(scopedRes, "fragment"),
      "struct FragmentInput {",
      "  @builtin(position) fragCoord: vec4<f32>,",
      ...wgslVaryingStructFields(plan.resources.varyings),
      "}",
      ...body,
    ],
    "\n",
  );
};

const buildShadowFragmentGlsl = (plan: ShadowShaderCompilePlan): string => {
  const lines = emitShadowFragLines(plan.material, "glsl");
  const corpus = EffArray.join(lines, "\n");
  const scopedRes = filterStageResources(plan.resources, corpus);
  return EffArray.join(
    declareLocalsOnce([
      "#version 300 es",
      "precision highp float;",
      "precision highp sampler2DArray;",
      "precision highp sampler2DShadow;",
      ...glslVaryingDecls(plan.resources.varyings, false),
      "uniform vec3 uCameraPos;",
      "uniform float uNearPlane;",
      "uniform float uFarPlane;",
      "uniform vec2 uResolution;",
      "uniform mat4 uViewMatrix;",
      "uniform mat4 uProjMatrix;",
      "uniform mat4 uCameraWorldMatrix;",
      ...glslUserBindingHeader(scopedRes, "fragment"),
      "void main() {",
      ...glslFragAttrVaryingLocals(plan.resources.varyings),
      ...emitReferencedAliases(corpus, "glsl", "fragment"),
      ...lines,
      "}",
    ]),
    "\n",
  );
};

export const compileShadowShadersForPlan = (
  plan: ShadowShaderCompilePlan,
): CompiledShadowShaders => ({
  shadowVertexWgsl: buildShadowVertexWgsl(plan),
  shadowFragmentWgsl: buildShadowFragmentWgsl(plan),
  shadowVertexGlsl: buildShadowVertexGlsl(plan),
  shadowFragmentGlsl: buildShadowFragmentGlsl(plan),
});

export const compileShadowMaterialShaders = (
  material: MaterialDescriptor,
  extras: readonly ExtraVertexAttribute[],
  coord: CoordinateSystemKind,
): CompiledShadowShaders =>
  compileShadowShadersForPlan({
    material,
    coord,
    hasInstanceMatrix: false,
    resources: emptyMaterialTslResources(extras),
  });
