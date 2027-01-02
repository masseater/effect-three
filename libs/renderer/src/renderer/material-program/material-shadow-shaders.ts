import { Array as EffArray, String as EffString } from "effect";

import type { ExtraVertexAttribute } from "#/renderer/scene-input/index.ts";
import type { CoordinateSystemKind, MaterialDescriptor } from "#/types.ts";

import {
  buildPlacedVertexGlsl,
  glslFragAttrVaryingLocals,
  glslVaryingDecls,
} from "./material-glsl-builder.ts";
import {
  finishGlslBody,
  finishWgslBody,
  glslUserBindingHeader,
  wgslUserBindingHeader,
  wgslUserUniformLocals,
} from "./material-shader-slots.ts";
import type { PlacedVertexPlan } from "./material-shader-slots.ts";
import {
  emptyMaterialTslResources,
  wgslFragVaryingLocals,
  wgslVaryingStructFields,
} from "./material-tsl-aliases.ts";
import type { MaterialTslResources } from "./material-tsl-aliases.ts";
import {
  WGSL_MATERIAL_UNIFORM_STRUCT,
  buildPlacedVertexWgsl,
  wgslDrawHeader,
} from "./material-wgsl-builder.ts";
import { shadowFragLines } from "./shadow-cast.ts";
import { withStageInputs } from "./stage-aliases.ts";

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

const shadowVertexPlan = (plan: ShadowShaderCompilePlan): PlacedVertexPlan => ({
  ctx: plan,
  rawLines: [],
  isShadow: true,
  scope: (corpus) => filterStageResources(plan.resources, corpus),
});

const buildShadowFragmentWgsl = (plan: ShadowShaderCompilePlan): string => {
  const lines = shadowFragLines(plan.material, "wgsl");
  const corpus = EffArray.join(lines, "\n");
  const scopedRes = filterStageResources(plan.resources, corpus);
  const body = finishWgslBody(
    [
      "@fragment fn main(inFrag: FragmentInput) {",
      "  _ = uMaterial.uRenderParams;",
      ...wgslFragVaryingLocals(plan.resources.varyings),
      ...wgslUserUniformLocals(scopedRes, "fragment", corpus),
      ...withStageInputs("fragment", "wgsl", lines),
      "}",
    ],
    scopedRes.userTextures,
  );
  return EffArray.join(
    [
      ...wgslDrawHeader(body),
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
  const lines = shadowFragLines(plan.material, "glsl");
  const corpus = EffArray.join(lines, "\n");
  const scopedRes = filterStageResources(plan.resources, corpus);
  return EffArray.join(
    finishGlslBody(
      [
        "#version 300 es",
        "precision highp float;",
        "precision highp sampler2DArray;",
        "precision highp sampler2DShadow;",
        ...glslVaryingDecls(plan.resources.varyings, false),
        "uniform mat4 uModelMatrix;",
        "uniform mat3 uNormalMatrix;",
        "uniform vec3 uCameraPos;",
        "uniform float uAlphaTest;",
        "uniform float uNearPlane;",
        "uniform float uFarPlane;",
        "uniform vec2 uResolution;",
        "uniform mat4 uViewMatrix;",
        "uniform mat4 uProjMatrix;",
        "uniform mat4 uCameraWorldMatrix;",
        ...glslUserBindingHeader(scopedRes, "fragment"),
        "void main() {",
        ...glslFragAttrVaryingLocals(plan.resources.varyings),
        ...withStageInputs("fragment", "glsl", lines),
        "}",
      ],
      plan.resources.userTextures,
    ),
    "\n",
  );
};

export const compileShadowShadersForPlan = (
  plan: ShadowShaderCompilePlan,
): CompiledShadowShaders => ({
  shadowVertexWgsl: buildPlacedVertexWgsl(shadowVertexPlan(plan)),
  shadowFragmentWgsl: buildShadowFragmentWgsl(plan),
  shadowVertexGlsl: buildPlacedVertexGlsl(shadowVertexPlan(plan)),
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
