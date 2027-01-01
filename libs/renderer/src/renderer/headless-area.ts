import { HALF, ONE, ZERO } from "@effect-three/core/numbers";
import { vec3Cross, vec3Dot, vec3Normalize, vec3Scale, vec3Sub } from "@effect-three/math/math";
import { evaluateAreaLobe, evaluateRectAreaLtc } from "@effect-three/shading/lights";
import { sampleTexture2D } from "@effect-three/shading/textures";
import { Number as EffNumber, Option } from "effect";

import type { LightDescriptor, RgbColor, TextureDescriptor, Vec2, Vec3 } from "#/types.ts";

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

/** @hime5 effect-three.renderer.headless-area.side */
const TABLE_SIDE = 64;

/** @hime5 effect-three.renderer.headless-area.spot */
interface AreaSpot {
  readonly worldPos: Vec3;
  readonly surface: HeadlessSurface;
  readonly table: TextureDescriptor;
}

const toTexel = (value: number): number => (value * (TABLE_SIDE - ONE) + HALF) / TABLE_SIDE;

const tablePlace = ({ normal, viewDir }: HeadlessSurface, rough: number): Vec2 => {
  const facing = EffNumber.clamp(vec3Dot(normal, viewDir), { minimum: ZERO, maximum: ONE });
  const grazing = Math.sqrt(ONE - facing);
  return { x: toTexel(Math.max(BRDF.minRoughness, rough)), y: toTexel(grazing) * HALF };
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
  const weight = sampleTexture2D(table, { ...place, y: place.y + HALF });
  const factor = evaluateAreaLobe(light, worldPos, {
    axis: { x: ZERO, y: ZERO, zz: ONE },
    turn: lobeTurn(surface, sampleTexture2D(table, place)),
  });
  const tinted = (value: number): number => value * weight.red + (ONE - value) * weight.green;
  const { red, green, blue } = lobe.specular;
  const fresnel = { red: tinted(red), green: tinted(green), blue: tinted(blue) };
  return multiplyRgb(light.color, fresnel, factor * light.intensity);
};

const blendSpecular = ({ baseColor, material }: HeadlessSurface): RgbColor => {
  const kept = { red: ONE, green: ONE, blue: ONE };
  return addRgb(
    multiplyRgb(DIELECTRIC, kept, ONE - material.metalness),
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
    return { red: ZERO, green: ZERO, blue: ZERO };
  }
  const spot = { worldPos, surface, table: light.areaTable.value() };
  const spread = evaluateRectAreaLtc(light, worldPos, normal);
  const lobe = { rough: material.roughness, specular: blendSpecular(surface) };
  const sheet = { rough: material.clearcoatRoughness, specular: DIELECTRIC };
  return applyClearcoat(
    addRgb(
      multiplyRgb(baseColor, spread, ONE - material.metalness),
      areaSpecular(light, spot, lobe),
    ),
    surface,
    areaSpecular(light, spot, sheet),
  );
};
