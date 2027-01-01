import {
  EIGHT,
  ELEVEN,
  FIFTEEN,
  FIVE,
  FOUR,
  FOURTEEN,
  HALF,
  NINE,
  ONE,
  SEVEN,
  SIX,
  TEN,
  THIRTEEN,
  THREE,
  TWELVE,
  TWO,
  ZERO,
} from "@effect-three/core/numbers";
import { linearToSrgb, vec3Length, vec3Normalize, vec3Sub } from "@effect-three/math/math";
import { evaluateLightContribution } from "@effect-three/shading/lights";
import { sampleTexture2D } from "@effect-three/shading/textures";
import { Number as EffNumber, Option, Predicate } from "effect";

import { applyToneMapping } from "#/output-color/index.ts";
import type {
  LightDescriptor,
  Mat4,
  MaterialDescriptor,
  RgbColor,
  TextureDescriptor,
  ToneMappingKind,
  Vec2,
  Vec3,
} from "#/types.ts";

import { addRgb, shadeDirect, shadeIndirect } from "./headless-brdf.ts";
import type { HeadlessSurface } from "./headless-brdf.ts";
import { resolveShadingFeatures } from "./shading-features.ts";

/** @hime5 effect-three.renderer.headless-shading.min-w */
const MIN_EPS = 1e-5;

/** @hime5 effect-three.renderer.headless-shading.shadow-bias */
const SHADOW_DEPTH_BIAS = 0.005;

/** @hime5 effect-three.renderer.headless-shading.min-depth-span */
const MIN_DEPTH_SPAN = 1e-4;

/** @hime5 effect-three.renderer.headless-shading.shadow-map */
export interface HeadlessShadowMap {
  readonly width: number;
  readonly height: number;
  readonly depthBuf: Float32Array;
  readonly lightShadowMatrix: Mat4;
  readonly isWebGlDepth: boolean;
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

const mapShadowDepth = (ndcZ: number, isWebGlDepth: boolean): number => {
  if (isWebGlDepth) {
    return ndcZ * HALF + HALF;
  }
  return ndcZ;
};

const projectToShadowUv = (
  worldPos: Vec3,
  shadow: HeadlessShadowMap,
): Option.Option<Readonly<{ uVal: number; vVal: number; depth: number }>> => {
  const mat = shadow.lightShadowMatrix;
  const cw =
    mat[THREE] * worldPos.x + mat[SEVEN] * worldPos.y + mat[ELEVEN] * worldPos.zz + mat[FIFTEEN];
  if (Math.abs(cw) <= MIN_EPS) {
    return Option.none();
  }
  const invW = ONE / cw;
  const ndcX =
    (mat[ZERO] * worldPos.x + mat[FOUR] * worldPos.y + mat[EIGHT] * worldPos.zz + mat[TWELVE]) *
    invW;
  const ndcY =
    (mat[ONE] * worldPos.x + mat[FIVE] * worldPos.y + mat[NINE] * worldPos.zz + mat[THIRTEEN]) *
    invW;
  const ndcZ =
    (mat[TWO] * worldPos.x + mat[SIX] * worldPos.y + mat[TEN] * worldPos.zz + mat[FOURTEEN]) * invW;
  return Option.some({
    uVal: ndcX * HALF + HALF,
    vVal: ndcY * HALF + HALF,
    depth: mapShadowDepth(ndcZ, shadow.isWebGlDepth),
  });
};

const sampleShadowDepthTest = (
  primary: HeadlessShadowMap,
  proj: Readonly<{ uVal: number; vVal: number; depth: number }>,
): number => {
  if (
    !EffNumber.between(proj.uVal, { minimum: ZERO, maximum: ONE }) ||
    !EffNumber.between(proj.vVal, { minimum: ZERO, maximum: ONE }) ||
    !EffNumber.between(proj.depth, { minimum: ZERO, maximum: ONE })
  ) {
    return ONE;
  }
  const sx = EffNumber.clamp(Math.floor(proj.uVal * primary.width), {
    minimum: ZERO,
    maximum: primary.width - ONE,
  });
  const sy = EffNumber.clamp(Math.floor(proj.vVal * primary.height), {
    minimum: ZERO,
    maximum: primary.height - ONE,
  });
  if (proj.depth - SHADOW_DEPTH_BIAS > (primary.depthBuf[sy * primary.width + sx] ?? ONE)) {
    return ZERO;
  }
  return ONE;
};

const evaluateShadowVisibility = (
  worldPos: Vec3,
  shadowMaps?: readonly HeadlessShadowMap[],
): number => {
  if (Predicate.isUndefined(shadowMaps)) {
    return ONE;
  }
  const primary = shadowMaps[ZERO];
  if (Predicate.isUndefined(primary)) {
    return ONE;
  }
  const projOpt = projectToShadowUv(worldPos, primary);
  if (Option.isNone(projOpt)) {
    return ONE;
  }
  return sampleShadowDepthTest(primary, projOpt.value);
};

const resolveLightShadowVis = (
  light: LightDescriptor,
  worldPos: Vec3,
  shadowMaps?: readonly HeadlessShadowMap[],
): number => {
  if (light.kind === "directional") {
    return evaluateShadowVisibility(worldPos, shadowMaps);
  }
  return ONE;
};

const lightContrib = (
  light: LightDescriptor,
  frag: FragmentInput,
  ctx: Readonly<{ surface: HeadlessSurface; shadowMaps: readonly HeadlessShadowMap[] | undefined }>,
): RgbColor => {
  if (light.kind === "directional" || light.kind === "point" || light.kind === "spot") {
    const lightDir = directLightDirection(light, frag.worldPos);
    const vis = resolveLightShadowVis(light, frag.worldPos, ctx.shadowMaps);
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
  for (const light of env.lights) {
    acc = addRgb(acc, lightContrib(light, frag, { surface, shadowMaps: env.shadowMaps }));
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
