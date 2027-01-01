import { HALF, ONE, ZERO } from "@effect-three/core/numbers";
import {
  linearToSrgb,
  vec3Add,
  vec3ApplyMat4,
  vec3Length,
  vec3Normalize,
  vec3Scale,
  vec3Sub,
} from "@effect-three/math/math";
import { evaluateLightContribution } from "@effect-three/shading/lights";
import { sampleTexture2D } from "@effect-three/shading/textures";
import { Array as EffArray, Number as EffNumber, Option } from "effect";

import { applyToneMapping } from "#/output-color/index.ts";
import type {
  DirectionalShadowCasterHandle,
  LightDescriptor,
  MaterialDescriptor,
  RgbColor,
  TextureDescriptor,
  ToneMappingKind,
  Vec2,
  Vec3,
} from "#/types.ts";

import { addRgb, shadeDirect, shadeIndirect } from "./headless-brdf.ts";
import type { HeadlessSurface } from "./headless-brdf.ts";
import { isDirectLightKind } from "./scene-lights.ts";
import { resolveShadingFeatures } from "./shading-features.ts";

/** @hime5 effect-three.renderer.headless-shading.min-depth-span */
const MIN_DEPTH_SPAN = 1e-4;

/** @hime5 effect-three.renderer.headless-shading.shadow-map */
export interface HeadlessShadowMap {
  readonly width: number;
  readonly height: number;
  readonly depthBuf: Float32Array;
  readonly lightSlot: number;
  readonly shadowMap: DirectionalShadowCasterHandle["shadowMap"];
}

/** @hime5 effect-three.renderer.headless-shading.frag-input */
interface FragmentInput {
  readonly worldPos: Vec3;
  readonly normal: Vec3;
  readonly uv: Vec2;
  readonly depth: number;
  readonly material: MaterialDescriptor;
  readonly albedoTex: Option.Option<TextureDescriptor>;
}

/** @hime5 effect-three.renderer.headless-shading.env */
export interface ShadingEnv {
  readonly toneMapping: ToneMappingKind;
  readonly exposure: number;
  readonly cameraPos: Vec3;
  readonly cameraNear: number;
  readonly cameraFar: number;
  readonly lights: readonly LightDescriptor[];
  readonly shadowMaps?: readonly HeadlessShadowMap[];
}

const directLightDirection = (light: LightDescriptor, worldPos: Vec3): Vec3 => {
  if (light.kind === "directional") {
    return vec3Normalize(vec3Sub(light.position, light.target));
  }
  return vec3Normalize(vec3Sub(light.position, worldPos));
};

const projectToShadowUv = (
  worldPos: Vec3,
  normal: Vec3,
  { shadowMap }: HeadlessShadowMap,
): Vec3 => {
  const shifted = vec3Add(worldPos, vec3Scale(normal, shadowMap.normalBias.value));
  const coord = vec3ApplyMat4(shifted, shadowMap.matrix.value);
  return { x: coord.x, y: coord.y, zz: coord.zz + shadowMap.bias.value };
};

const isUnit = EffNumber.between({ minimum: ZERO, maximum: ONE });

const texelIndex = (coord: number, size: number): number =>
  EffNumber.clamp(Math.floor(coord * size), { minimum: ZERO, maximum: size - ONE });

const sampleShadowDepthTest = (shadow: HeadlessShadowMap, coord: Vec3): number => {
  if (!isUnit(coord.x) || !isUnit(coord.y) || coord.zz > ONE) {
    return ONE;
  }
  const row = texelIndex(coord.y, shadow.height);
  const col = texelIndex(coord.x, shadow.width);
  if (coord.zz > (shadow.depthBuf[row * shadow.width + col] ?? ONE)) {
    return ONE - shadow.shadowMap.intensity.value;
  }
  return ONE;
};

const shadowVisibility = (
  frag: FragmentInput,
  shadowMaps: readonly HeadlessShadowMap[],
  slot: number,
): number =>
  EffArray.findFirst(shadowMaps, (map) => map.lightSlot === slot).pipe(
    Option.match({
      onNone: () => ONE,
      onSome: (map) =>
        sampleShadowDepthTest(map, projectToShadowUv(frag.worldPos, frag.normal, map)),
    }),
  );

const lightContrib = (
  light: LightDescriptor,
  frag: FragmentInput,
  ctx: Readonly<{
    surface: HeadlessSurface;
    shadowMaps: readonly HeadlessShadowMap[];
    slot: number;
  }>,
): RgbColor => {
  if (isDirectLightKind(light.kind)) {
    const lightDir = directLightDirection(light, frag.worldPos);
    const vis = shadowVisibility(frag, ctx.shadowMaps, ctx.slot);
    const lit = shadeDirect(
      evaluateLightContribution(light, frag.worldPos, lightDir),
      ctx.surface,
      lightDir,
    );
    return { red: lit.red * vis, green: lit.green * vis, blue: lit.blue * vis };
  }
  const irradiance = evaluateLightContribution(light, frag.worldPos, ctx.surface.normal);
  return shadeIndirect(light, irradiance, ctx.surface);
};

const evaluateLitColor = (frag: FragmentInput, baseColor: RgbColor, env: ShadingEnv): RgbColor => {
  const surface: HeadlessSurface = {
    normal: frag.normal,
    viewDir: vec3Normalize(vec3Sub(env.cameraPos, frag.worldPos)),
    material: frag.material,
    baseColor,
  };
  const { emissive, emissiveIntensity } = frag.material;
  let acc: RgbColor = {
    red: emissive.red * emissiveIntensity,
    green: emissive.green * emissiveIntensity,
    blue: emissive.blue * emissiveIntensity,
  };
  const shadowMaps = env.shadowMaps ?? [];
  let slot = ZERO;
  for (const light of env.lights) {
    acc = addRgb(acc, lightContrib(light, frag, { surface, shadowMaps, slot }));
    if (isDirectLightKind(light.kind)) {
      slot += ONE;
    }
  }
  return acc;
};

const resolveBaseColorAndAlpha = (
  frag: FragmentInput,
): Readonly<{ baseColor: RgbColor; alpha: number }> => {
  if (Option.isNone(frag.albedoTex)) {
    return { baseColor: frag.material.color, alpha: frag.material.opacity };
  }
  const tex = sampleTexture2D(frag.albedoTex.value, frag.uv);
  return {
    baseColor: {
      red: frag.material.color.red * tex.red,
      green: frag.material.color.green * tex.green,
      blue: frag.material.color.blue * tex.blue,
    },
    alpha: frag.material.opacity * tex.alpha,
  };
};

const shadeUtilityKind = (
  frag: FragmentInput,
  alpha: number,
  env: ShadingEnv,
): Option.Option<readonly [number, number, number, number]> => {
  if (frag.material.kind === "normal") {
    return Option.some([
      frag.normal.x * HALF + HALF,
      frag.normal.y * HALF + HALF,
      frag.normal.zz * HALF + HALF,
      alpha,
    ]);
  }
  if (frag.material.kind === "depth") {
    const distCam = vec3Length(vec3Sub(env.cameraPos, frag.worldPos));
    const span = Math.max(MIN_DEPTH_SPAN, env.cameraFar - env.cameraNear);
    const shade =
      ONE - EffNumber.clamp((distCam - env.cameraNear) / span, { minimum: ZERO, maximum: ONE });
    return Option.some([shade, shade, shade, alpha]);
  }
  return Option.none();
};

const resolveLinearRgb = (frag: FragmentInput, baseColor: RgbColor, env: ShadingEnv): RgbColor => {
  if (resolveShadingFeatures(frag.material).model === "unlit") {
    return baseColor;
  }
  return evaluateLitColor(frag, baseColor, env);
};

export const finalizeHeadlessRgba = (
  linearRgb: RgbColor,
  alpha: number,
  spec: Readonly<{ toneMapped: boolean; toneMapping: ToneMappingKind; exposure: number }>,
): readonly [number, number, number, number] => {
  const clampedA = EffNumber.clamp(alpha, { minimum: ZERO, maximum: ONE });
  if (!spec.toneMapped) {
    return [linearRgb.red, linearRgb.green, linearRgb.blue, clampedA];
  }
  const mapped = applyToneMapping(spec.toneMapping, linearRgb, spec.exposure);
  return [
    linearToSrgb(EffNumber.clamp(mapped.red, { minimum: ZERO, maximum: ONE })),
    linearToSrgb(EffNumber.clamp(mapped.green, { minimum: ZERO, maximum: ONE })),
    linearToSrgb(EffNumber.clamp(mapped.blue, { minimum: ZERO, maximum: ONE })),
    clampedA,
  ];
};

export const shadeFragment = (
  frag: FragmentInput,
  env: ShadingEnv,
): Option.Option<readonly [number, number, number, number]> => {
  const { baseColor, alpha } = resolveBaseColorAndAlpha(frag);
  if (frag.material.alphaTest > ZERO && alpha < frag.material.alphaTest) {
    return Option.none();
  }
  const util = shadeUtilityKind(frag, alpha, env);
  if (Option.isSome(util)) {
    return util;
  }
  return Option.some(
    finalizeHeadlessRgba(resolveLinearRgb(frag, baseColor, env), alpha, {
      toneMapped: frag.material.toneMapped,
      toneMapping: env.toneMapping,
      exposure: env.exposure,
    }),
  );
};
