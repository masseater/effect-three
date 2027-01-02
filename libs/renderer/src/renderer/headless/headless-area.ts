import { vec3Cross, vec3Dot, vec3Normalize, vec3Scale, vec3Sub } from "@effect-three/math/math";
import { MIDPOINT, STEP, WHOLE } from "@effect-three/numbers";
import { evaluateAreaLobe, evaluateRectAreaLtc } from "@effect-three/shading/lights";
import { sampleTexture2D } from "@effect-three/shading/textures";
import { Number as EffNumber, Option } from "effect";

import type { Vec3 } from "#/renderer/contract.ts";
import type { LightDescriptor, RgbColor, TextureDescriptor } from "#/types.ts";

import type { Vec2 } from "./contract.ts";
import {
  BRDF,
  DIELECTRIC,
  addRgb,
  applyClearcoat,
  isPhysical,
  multiplyRgb,
} from "./headless-brdf.ts";
import type { HeadlessSurface } from "./headless-brdf.ts";

export { addRgb, shadeDirect, shadeIndirect } from "./headless-brdf.ts";
export type { HeadlessSurface } from "./headless-brdf.ts";

export { sampleTexture2D } from "@effect-three/shading/textures";

export { evaluateFogFactor, evaluateLightContribution } from "@effect-three/shading/lights";

/** @hime5 effect-three.renderer.headless-area.side */
const TABLE_SIDE = 64;

/** @hime5 effect-three.renderer.headless-area.spot */
interface AreaSpot {
  readonly worldPos: Vec3;
  readonly surface: HeadlessSurface;
  readonly table: TextureDescriptor;
}

const toTexel = (value: number): number => (value * (TABLE_SIDE - STEP) + MIDPOINT) / TABLE_SIDE;

const tablePlace = ({ normal, viewDir }: HeadlessSurface, rough: number): Vec2 => {
  const facing = EffNumber.clamp(vec3Dot(normal, viewDir), { minimum: 0, maximum: 1 });
  const grazing = Math.sqrt(WHOLE - facing);
  return { x: toTexel(Math.max(BRDF.minRoughness, rough)), y: toTexel(grazing) * MIDPOINT };
};

const lobeTurn = (
  { normal, viewDir }: HeadlessSurface,
  shape: ReturnType<typeof sampleTexture2D>,
): ((ray: Vec3) => Vec3) => {
  const upright = vec3Scale(normal, vec3Dot(viewDir, normal));
  const tangent = vec3Normalize(vec3Sub(viewDir, upright));
  const bitangent = vec3Cross(normal, tangent);
  return (ray) => {
    const along = vec3Dot(tangent, ray);
    const above = vec3Dot(normal, ray);
    return {
      x: shape.red * along + shape.blue * above,
      y: vec3Dot(bitangent, ray),
      zz: shape.green * along + shape.alpha * above,
    };
  };
};

const areaSpecular = (
  light: LightDescriptor,
  { worldPos, surface, table }: AreaSpot,
  lobe: Readonly<{ rough: number; specular: RgbColor }>,
): RgbColor => {
  const place = tablePlace(surface, lobe.rough);
  const weight = sampleTexture2D(table, { ...place, y: place.y + MIDPOINT });
  const factor = evaluateAreaLobe(light, worldPos, {
    axis: { x: 0, y: 0, zz: 1 },
    turn: lobeTurn(surface, sampleTexture2D(table, place)),
  });
  const tinted = (value: number): number => value * weight.red + (WHOLE - value) * weight.green;
  const { red, green, blue } = lobe.specular;
  const fresnel = { red: tinted(red), green: tinted(green), blue: tinted(blue) };
  return multiplyRgb(light.color, fresnel, factor * light.intensity);
};

const blendSpecular = ({ baseColor, material }: HeadlessSurface): RgbColor => {
  const kept = { red: 1, green: 1, blue: 1 };
  return addRgb(
    multiplyRgb(DIELECTRIC, kept, WHOLE - material.metalness),
    multiplyRgb(baseColor, kept, material.metalness),
  );
};

export const shadeArea = (
  light: LightDescriptor,
  worldPos: Vec3,
  surface: HeadlessSurface,
): RgbColor => {
  const { material, baseColor, normal } = surface;
  if (Option.isNone(light.areaTable) || !isPhysical(material)) {
    return { red: 0, green: 0, blue: 0 };
  }
  const spot = { worldPos, surface, table: light.areaTable.value() };
  const spread = evaluateRectAreaLtc(light, worldPos, normal);
  const lobe = { rough: material.roughness, specular: blendSpecular(surface) };
  const sheet = { rough: material.clearcoatRoughness, specular: DIELECTRIC };
  return applyClearcoat(
    addRgb(
      multiplyRgb(baseColor, spread, WHOLE - material.metalness),
      areaSpecular(light, spot, lobe),
    ),
    surface,
    areaSpecular(light, spot, sheet),
  );
};
