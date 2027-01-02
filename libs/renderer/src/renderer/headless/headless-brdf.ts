import { vec3Add, vec3Dot, vec3Normalize, vec3Scale, vec3Sub } from "@effect-three/math/math";
import { MIDPOINT, NOTHING, STEP, TWICE, WHOLE } from "@effect-three/numbers";
import {
  evaluatePbrBrdf,
  fresnelSchlick,
  ggxDistribution,
  sampleDfgLut,
  smithGgxCorrelated,
} from "@effect-three/shading/materials";
import { Number as EffNumber } from "effect";

import type { Vec3 } from "#/renderer/contract.ts";
import type { LightDescriptor, MaterialDescriptor, RgbColor } from "#/types.ts";

/** @hime5 effect-three.renderer.headless-brdf.constants */
export const BRDF = {
  dielectricF0: 0.04,
  minRoughness: 0.045,
  minShininess: 1e-4,
  toonEdge: 0.7,
  phongGeometry: 0.25,
  averageFresnel: 0.047619,
  minHemisphereWidth: 2e-4,
} as const;

/** @hime5 effect-three.renderer.headless-brdf.dielectric */
export const DIELECTRIC: RgbColor = {
  red: BRDF.dielectricF0,
  green: BRDF.dielectricF0,
  blue: BRDF.dielectricF0,
};

/** @hime5 effect-three.renderer.headless-brdf.surface */
export interface HeadlessSurface {
  readonly normal: Vec3;
  readonly viewDir: Vec3;
  readonly material: MaterialDescriptor;
  readonly baseColor: RgbColor;
}

const unit = (val: number): number => EffNumber.clamp(val, { minimum: 0, maximum: 1 });

const mapRgb = (color: RgbColor, channel: (value: number) => number): RgbColor => ({
  red: channel(color.red),
  green: channel(color.green),
  blue: channel(color.blue),
});

export const multiplyRgb = (first: RgbColor, second: RgbColor, factor: number): RgbColor => ({
  red: first.red * second.red * factor,
  green: first.green * second.green * factor,
  blue: first.blue * second.blue * factor,
});

export const addRgb = (first: RgbColor, second: RgbColor): RgbColor => ({
  red: first.red + second.red,
  green: first.green + second.green,
  blue: first.blue + second.blue,
});

export const isPhysical = (material: MaterialDescriptor): boolean =>
  material.kind === "standard" || material.kind === "physical";

const coatWeight = (material: MaterialDescriptor): number => {
  if (material.kind === "physical") {
    return material.clearcoat;
  }
  return NOTHING;
};

const phongBrdf = (surface: HeadlessSurface, lightDir: Vec3): RgbColor => {
  const halfVec = vec3Normalize(vec3Add(lightDir, surface.viewDir));
  const nDotH = unit(vec3Dot(surface.normal, halfVec));
  const vDotH = unit(vec3Dot(surface.viewDir, halfVec));
  const shine = Math.max(BRDF.minShininess, surface.material.shininess);
  const dist = ((shine * MIDPOINT + WHOLE) / Math.PI) * nDotH ** shine * BRDF.phongGeometry;
  const fresnel = fresnelSchlick(vDotH, surface.material.specularColor);
  return {
    red: surface.baseColor.red / Math.PI + fresnel.red * dist,
    green: surface.baseColor.green / Math.PI + fresnel.green * dist,
    blue: surface.baseColor.blue / Math.PI + fresnel.blue * dist,
  };
};

export const applyClearcoat = (
  base: RgbColor,
  surface: HeadlessSurface,
  coatLight: RgbColor,
): RgbColor => {
  const coat = coatWeight(surface.material);
  if (coat <= NOTHING) {
    return base;
  }
  const nDotV = unit(vec3Dot(surface.normal, surface.viewDir));
  const keep = WHOLE - coat * fresnelSchlick(nDotV, DIELECTRIC).red;
  return {
    red: base.red * keep + coat * coatLight.red,
    green: base.green * keep + coat * coatLight.green,
    blue: base.blue * keep + coat * coatLight.blue,
  };
};

const shadePhysical = (radiance: RgbColor, surface: HeadlessSurface, lightDir: Vec3): RgbColor => {
  const halfVec = vec3Normalize(vec3Add(lightDir, surface.viewDir));
  const angles = {
    nDotH: unit(vec3Dot(surface.normal, halfVec)),
    nDotV: unit(vec3Dot(surface.normal, surface.viewDir)),
    nDotL: unit(vec3Dot(surface.normal, lightDir)),
    vDotH: unit(vec3Dot(surface.viewDir, halfVec)),
  };
  const coatRoughness = surface.material.clearcoatRoughness;
  const coatSpec =
    fresnelSchlick(angles.vDotH, DIELECTRIC).red *
    ggxDistribution(angles.nDotH, coatRoughness) *
    smithGgxCorrelated(angles.nDotV, angles.nDotL, coatRoughness) *
    angles.nDotL;
  return applyClearcoat(
    multiplyRgb(evaluatePbrBrdf(angles, surface.baseColor, surface.material), radiance, WHOLE),
    surface,
    mapRgb(radiance, (value) => value * coatSpec),
  );
};

const shadeToon = (radiance: RgbColor, surface: HeadlessSurface, cosine: number): RgbColor => {
  let band: number = BRDF.toonEdge;
  if (cosine * MIDPOINT + MIDPOINT >= BRDF.toonEdge) {
    band = WHOLE;
  }
  return multiplyRgb(surface.baseColor, radiance, band / Math.PI);
};

const shadeFacing = (radiance: RgbColor, surface: HeadlessSurface, lightDir: Vec3): RgbColor => {
  const nDotL = unit(vec3Dot(surface.normal, lightDir));
  if (isPhysical(surface.material)) {
    return shadePhysical(radiance, surface, lightDir);
  }
  if (surface.material.kind === "phong") {
    return multiplyRgb(phongBrdf(surface, lightDir), radiance, nDotL);
  }
  return multiplyRgb(surface.baseColor, radiance, nDotL / Math.PI);
};

export const shadeDirect = (
  radiance: RgbColor,
  surface: HeadlessSurface,
  lightDir: Vec3,
): RgbColor => {
  const cosine = vec3Dot(surface.normal, lightDir);
  if (surface.material.kind === "toon") {
    return shadeToon(radiance, surface, cosine);
  }
  if (cosine <= NOTHING) {
    return { red: 0, green: 0, blue: 0 };
  }
  return shadeFacing(radiance, surface, lightDir);
};

const multiScatter = (
  specular: RgbColor,
  dfg: Readonly<{ scale: number; bias: number }>,
): RgbColor => {
  const ems = WHOLE - (dfg.scale + dfg.bias);
  return mapRgb(specular, (value) => {
    const single = value * dfg.scale + dfg.bias;
    const average = value + (WHOLE - value) * BRDF.averageFresnel;
    return single + ((single * average) / (WHOLE - ems * average)) * ems;
  });
};

const skyShare = (surface: HeadlessSurface, up: Vec3, roughness: number): number => {
  const { normal, viewDir } = surface;
  const mirrored = vec3Sub(vec3Scale(normal, TWICE * vec3Dot(normal, viewDir)), viewDir);
  const alpha = roughness * roughness;
  const lobe = (alpha * TWICE) / (alpha + STEP);
  const weight = alpha * alpha;
  const bent = vec3Add(vec3Scale(mirrored, WHOLE - weight), vec3Scale(normal, weight));
  const cosine = vec3Dot(vec3Normalize(bent), up);
  const spread = Math.sqrt(cosine * cosine + lobe * lobe * (WHOLE - cosine * cosine));
  return unit(cosine / Math.max(TWICE * spread, BRDF.minHemisphereWidth) + MIDPOINT);
};

const hemisphereRadiance = (
  light: LightDescriptor,
  surface: HeadlessSurface,
  roughness: number,
): RgbColor => {
  const sky = skyShare(surface, vec3Normalize(light.position), roughness);
  const scale = light.intensity / Math.PI;
  return addRgb(
    mapRgb(light.groundColor, (value) => value * (WHOLE - sky) * scale),
    mapRgb(light.color, (value) => value * sky * scale),
  );
};

const indirectRadiance = (
  light: LightDescriptor,
  surface: HeadlessSurface,
  roughness: number,
): RgbColor => {
  if (light.kind === "ambient") {
    return mapRgb(light.color, (value) => (value * light.intensity) / Math.PI);
  }
  if (light.kind === "hemisphere") {
    return hemisphereRadiance(light, surface, roughness);
  }
  return { red: 0, green: 0, blue: 0 };
};

const indirectBase = (
  light: LightDescriptor,
  irradiance: RgbColor,
  surface: HeadlessSurface,
): RgbColor => {
  const { baseColor, material } = surface;
  const roughness = Math.max(BRDF.minRoughness, material.roughness);
  const dfg = sampleDfgLut(unit(vec3Dot(surface.normal, surface.viewDir)), roughness);
  const dielectric = multiScatter(DIELECTRIC, dfg).red;
  const scatter = mapRgb(
    multiScatter(baseColor, dfg),
    (value) => dielectric + (value - dielectric) * material.metalness,
  );
  const diffuse = ((WHOLE - material.metalness) * (WHOLE - dielectric)) / Math.PI;
  return addRgb(
    multiplyRgb(baseColor, irradiance, diffuse),
    multiplyRgb(scatter, indirectRadiance(light, surface, roughness), WHOLE),
  );
};

const indirectCoat = (light: LightDescriptor, surface: HeadlessSurface): RgbColor => {
  const roughness = Math.max(BRDF.minRoughness, surface.material.clearcoatRoughness);
  const dfg = sampleDfgLut(unit(vec3Dot(surface.normal, surface.viewDir)), roughness);
  const reflectance = BRDF.dielectricF0 * dfg.scale + dfg.bias;
  return mapRgb(indirectRadiance(light, surface, roughness), (value) => value * reflectance);
};

export const shadeIndirect = (
  light: LightDescriptor,
  irradiance: RgbColor,
  surface: HeadlessSurface,
): RgbColor => {
  if (!isPhysical(surface.material)) {
    return multiplyRgb(surface.baseColor, irradiance, WHOLE / Math.PI);
  }
  return applyClearcoat(
    indirectBase(light, irradiance, surface),
    surface,
    indirectCoat(light, surface),
  );
};
