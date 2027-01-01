import { Array as EffArray, Option } from "effect";

import type { MaterialDescriptor } from "#/types.ts";

import { customLightingLines } from "./custom-lighting.ts";
import {
  emitBaseAndMaskOverrides,
  emitNormalOverride,
  emitPostLightHookLines,
  emitSurfaceOverrides,
} from "./material-shader-slots.ts";
import type { FragCompileContext } from "./material-shader-slots.ts";
import type { ShaderDialect } from "./material-tsl-hooks.ts";
import { emitLightNodeLines, hasShaderIdent } from "./material-tsl-light-bindings.ts";
import { emitLitBody } from "./shading-body.ts";
import { shadingEmitter } from "./shading-dialect.ts";
import { resolveShadingFeatures, usesDfgLut, usesEnvironment } from "./shading-features.ts";
import { emitShadingFunctions } from "./shading-functions.ts";

export { opaqueAlphaLines } from "./shading-features.ts";
export { surfaceNormalLines } from "./shading-dialect.ts";

const scaleAttenuation = (code: string): string => `atten = atten * max(0.0, ${code});`;

const scaleShadow = (code: string): string => `lightShadow = lightShadow * ${code};`;

const emitMaterialLitLines = (
  ctx: FragCompileContext,
  dialect: ShaderDialect,
): readonly string[] => {
  const emit = shadingEmitter(dialect);
  const customLights = emitLightNodeLines(ctx.customLightNodes, dialect, scaleAttenuation);
  return emitLitBody(emit, {
    features: resolveShadingFeatures(ctx.material),
    maxLights: ctx.maxLights,
    overrides: emitSurfaceOverrides(ctx.material, dialect),
    custom: customLightingLines(emit, ctx.material, EffArray.isReadonlyArrayNonEmpty(customLights)),
    customLights,
    lightShadows: emitLightNodeLines(ctx.lightShadowNodes, dialect, scaleShadow),
  });
};

const shadedNormalLines = (
  material: MaterialDescriptor,
  dialect: ShaderDialect,
): readonly string[] => {
  const emit = shadingEmitter(dialect);
  return [emit.mutable("vec3", "norm", "faceNormal"), ...emitNormalOverride(material, dialect)];
};

export const boundNormalLines = (
  material: MaterialDescriptor,
  dialect: ShaderDialect,
  corpus: string,
): readonly string[] => {
  const lines = [...shadedNormalLines(material, dialect)];
  const emit = shadingEmitter(dialect);
  if (Option.isNone(material.hooks.normalNode)) {
    return lines;
  }
  if (hasShaderIdent(corpus, "tsl_normalWorld")) {
    lines.push("  tsl_normalWorld = norm;");
  }
  if (hasShaderIdent(corpus, "tsl_normalView")) {
    lines.push(
      `  tsl_normalView = normalize((${emit.inputs.viewMatrix} * ${emit.vec4}(norm, 0.0)).xyz);`,
    );
  }
  return lines;
};

/** @hime5 effect-three.renderer.material-lit-lines.surface */
export interface SurfaceLines {
  readonly normal: readonly string[];
  readonly base: readonly string[];
  readonly lit: readonly string[];
  readonly post: readonly string[];
}

export const emitSurfaceLines = (
  ctx: FragCompileContext,
  dialect: ShaderDialect,
): SurfaceLines => ({
  normal: shadedNormalLines(ctx.material, dialect),
  base: emitBaseAndMaskOverrides(ctx.material, dialect),
  lit: emitMaterialLitLines(ctx, dialect),
  post: emitPostLightHookLines(ctx, dialect),
});

export const diffuseColorAlias = (dialect: ShaderDialect, corpus: string): readonly string[] => {
  const emit = shadingEmitter(dialect);
  if (hasShaderIdent(corpus, "tsl_diffuseColor")) {
    return [emit.constant("vec4", "tsl_diffuseColor", `${emit.vec4}(baseColor, outAlpha)`)];
  }
  return [];
};

export const emitMaterialShadingFunctions = (
  material: MaterialDescriptor,
  dialect: ShaderDialect,
): readonly string[] =>
  emitShadingFunctions(shadingEmitter(dialect), resolveShadingFeatures(material));

export const wgslShadingBindingLines = (material: MaterialDescriptor): readonly string[] => {
  const lines: string[] = [];
  if (usesDfgLut(material)) {
    lines.push(
      "@group(0) @binding(7) var uDfgLut: texture_2d<f32>;",
      "@group(0) @binding(8) var uDfgSampler: sampler;",
    );
  }
  if (usesEnvironment(material)) {
    lines.push(
      "@group(0) @binding(9) var uEnvMap: texture_cube<f32>;",
      "@group(0) @binding(10) var uEnvSampler: sampler;",
    );
  }
  return lines;
};
