import type { MaterialDescriptor } from "#/types.ts";

import { emitNormalOverride, emitSurfaceOverrides } from "./material-shader-slots.ts";
import type { FragCompileContext } from "./material-shader-slots.ts";
import type { ShaderDialect } from "./material-tsl-hooks.ts";
import { emitCustomLightNodeLines } from "./material-tsl-light-bindings.ts";
import { emitLitBody } from "./shading-body.ts";
import { shadingEmitter } from "./shading-dialect.ts";
import { resolveShadingFeatures, usesDfgLut } from "./shading-features.ts";
import { emitShadingFunctions } from "./shading-functions.ts";

export { surfaceNormalLines } from "./shading-dialect.ts";

export const emitMaterialLitLines = (
  ctx: FragCompileContext,
  dialect: ShaderDialect,
): readonly string[] =>
  emitLitBody(shadingEmitter(dialect), {
    features: resolveShadingFeatures(ctx.material),
    maxLights: ctx.maxLights,
    normalOverride: emitNormalOverride(ctx.material, dialect),
    overrides: emitSurfaceOverrides(ctx.material, dialect),
    customLights: emitCustomLightNodeLines(ctx.customLightNodes, dialect),
  });

export const emitMaterialShadingFunctions = (
  material: MaterialDescriptor,
  dialect: ShaderDialect,
): readonly string[] =>
  emitShadingFunctions(shadingEmitter(dialect), resolveShadingFeatures(material));

export const wgslDfgBindingLines = (material: MaterialDescriptor): readonly string[] => {
  if (usesDfgLut(material)) {
    return [
      "@group(0) @binding(7) var uDfgLut: texture_2d<f32>;",
      "@group(0) @binding(8) var uDfgSampler: sampler;",
    ];
  }
  return [];
};
