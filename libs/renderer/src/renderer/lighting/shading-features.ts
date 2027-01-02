import { NOTHING } from "@effect-three/numbers";
import { Array as EffArray, Option } from "effect";

import { environmentFeatures, isEnvironmentLit } from "#/renderer/frame-state/index.ts";
import { isOpaqueMaterial, isTransmissive } from "#/renderer/material-transparency.ts";
import type { MaterialDescriptor, MaterialKind } from "#/types.ts";

export { isOpaqueMaterial as isOpaqueSurface } from "#/renderer/material-transparency.ts";

/** @hime5 effect-three.renderer.shading-features.model */
export type ShadingModel =
  | "unlit"
  | "matcap"
  | "normal"
  | "depth"
  | "shadow"
  | "lambert"
  | "phong"
  | "toon"
  | "physical"
  | "custom";

/** @hime5 effect-three.renderer.shading-features.features */
export interface ShadingFeatures {
  readonly model: ShadingModel;
  readonly layered: boolean;
  readonly clearcoat: boolean;
  readonly sheen: boolean;
  readonly iridescence: boolean;
  readonly anisotropy: boolean;
  readonly retroreflection: boolean;
  readonly diffuseRoughness: boolean;
  readonly environment: boolean;
  readonly transmission: boolean;
  readonly dispersion: boolean;
  readonly samplesEnvironment: boolean;
  readonly reflects: boolean;
  readonly refracts: boolean;
}

/** @hime5 effect-three.renderer.shading-features.models */
const MODEL_BY_KIND: Readonly<Record<MaterialKind, ShadingModel>> = {
  basic: "unlit",
  node: "unlit",
  sprite: "unlit",
  points: "unlit",
  "line-basic": "unlit",
  "line-dashed": "unlit",
  shader: "unlit",
  "raw-shader": "unlit",
  matcap: "matcap",
  normal: "normal",
  depth: "depth",
  shadow: "shadow",
  lambert: "lambert",
  phong: "phong",
  toon: "toon",
  standard: "physical",
  physical: "physical",
};

const shadingModelOf = (material: MaterialDescriptor): ShadingModel => {
  if (Option.isSome(material.hooks.lightingModel)) {
    return "custom";
  }
  return MODEL_BY_KIND[material.kind];
};

const uses = (amount: number, hook: MaterialDescriptor["hooks"]["sheenNode"]): boolean =>
  amount > NOTHING || Option.isSome(hook);

export const resolveShadingFeatures = (material: MaterialDescriptor): ShadingFeatures => {
  const layered = material.kind === "physical";
  const { hooks } = material;
  return {
    model: shadingModelOf(material),
    layered,
    clearcoat: layered && uses(material.clearcoat, hooks.clearcoatNode),
    sheen: layered && uses(material.sheen, hooks.sheenNode),
    iridescence: layered && uses(material.iridescence, hooks.iridescenceNode),
    anisotropy: layered && uses(material.anisotropy, hooks.anisotropyNode),
    retroreflection: layered && uses(material.retroreflectivity, hooks.retroreflectivityNode),
    diffuseRoughness: layered && uses(material.diffuseRoughness, hooks.diffuseRoughnessNode),
    environment: isEnvironmentLit(material.kind),
    ...environmentFeatures(material),
    transmission: isTransmissive(material),
    dispersion: uses(material.dispersion, hooks.dispersionNode),
  };
};

export const usesDfgLut = (material: MaterialDescriptor): boolean =>
  shadingModelOf(material) === "physical";

export const shadingVariantKey = (material: MaterialDescriptor): string => {
  const features = resolveShadingFeatures(material);
  return EffArray.join(
    [
      material.kind,
      material.side,
      String(material.flatShading),
      String(isOpaqueMaterial(material)),
      String(features.clearcoat),
      String(features.sheen),
      String(features.iridescence),
      String(features.anisotropy),
      String(features.retroreflection),
      String(features.diffuseRoughness),
      String(features.transmission),
      String(features.dispersion),
      String(features.samplesEnvironment),
      String(features.reflects),
      String(features.refracts),
      material.combine,
      material.depthPacking,
      String(material.sizeAttenuation),
      String(material.alphaHash),
      String(material.alphaToCoverage),
    ],
    ",",
  );
};

export const wgslShadingBindingLines = (
  material: MaterialDescriptor,
  hasAreaLights: boolean,
): readonly string[] => {
  const lines: string[] = [];
  if (usesDfgLut(material)) {
    lines.push(
      "@group(0) @binding(7) var uDfgLut: texture_2d<f32>;",
      "@group(0) @binding(8) var uDfgLut_sampler: sampler;",
    );
    if (hasAreaLights) {
      lines.push(
        "@group(0) @binding(11) var uAreaTable: texture_2d<f32>;",
        "@group(0) @binding(12) var uAreaTable_sampler: sampler;",
      );
    }
  }
  if (environmentFeatures(material).samplesEnvironment) {
    lines.push(
      "@group(0) @binding(9) var uEnvMap: texture_cube<f32>;",
      "@group(0) @binding(10) var uEnvMap_sampler: sampler;",
    );
  }
  return lines;
};
