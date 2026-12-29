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
import {
  linearToSrgb,
  vec3Add,
  vec3Dot,
  vec3Length,
  vec3Normalize,
  vec3Sub,
} from "@effect-three/math/math";
import { evaluateLightContribution } from "@effect-three/shading/lights";
import {
  evaluatePbrBrdf,
  fresnelSchlick,
  ggxDistribution,
  smithGgxCorrelated,
} from "@effect-three/shading/materials";
import { sampleTexture2D } from "@effect-three/shading/textures";
import { Number as EffNumber, Option, Predicate } from "effect";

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

import { applyToneMapping } from "./tone-mapping.ts";

/** @hime5 effect-three.renderer.headless-shading.min-w */
const MIN_EPS = 1e-5;

/** @hime5 effect-three.renderer.headless-shading.shadow-bias */
const SHADOW_DEPTH_BIAS = 0.005;

/** @hime5 effect-three.renderer.headless-shading.min-depth-span */
const MIN_DEPTH_SPAN = 1e-4;

/** @hime5 effect-three.renderer.headless-shading.dielectric-f0 */
const COAT_F0 = 0.04;

/** @hime5 effect-three.renderer.headless-shading.toon-low */
const TOON_EDGE_LOW = 0.05;

/** @hime5 effect-three.renderer.headless-shading.toon-mid */
const TOON_EDGE_MID = 0.45;

/** @hime5 effect-three.renderer.headless-shading.toon-high */
const TOON_EDGE_HIGH = 0.8;

/** @hime5 effect-three.renderer.headless-shading.toon-w1 */
const TOON_BAND_WEIGHT = 0.35;

/** @hime5 effect-three.renderer.headless-shading.toon-w3 */
const TOON_TOP_WEIGHT = 0.3;

/** @hime5 effect-three.renderer.headless-shading.phong-max-shine */
const PHONG_MAX_SHINE = 128;

/** @hime5 effect-three.renderer.headless-shading.phong-min-shine */
const PHONG_MIN_SHINE = 8;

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

const toonFactor = (nDotL: number): number => {
  let band = ZERO;
  if (nDotL >= TOON_EDGE_LOW) {
    band += TOON_BAND_WEIGHT;
  }
  if (nDotL >= TOON_EDGE_MID) {
    band += TOON_BAND_WEIGHT;
  }
  if (nDotL >= TOON_EDGE_HIGH) {
    band += TOON_TOP_WEIGHT;
  }
  return band;
};

const shadePhong = (
  rad: RgbColor,
  baseColor: RgbColor,
  spec: Readonly<{ nDotL: number; nDotH: number; roughness: number }>,
): RgbColor => {
  const shine = PHONG_MAX_SHINE + (PHONG_MIN_SHINE - PHONG_MAX_SHINE) * spec.roughness;
  const spc = spec.nDotH ** shine * HALF;
  const diffScale = spec.nDotL / Math.PI;
  return {
    red: (baseColor.red * diffScale + spc) * rad.red,
    green: (baseColor.green * diffScale + spc) * rad.green,
    blue: (baseColor.blue * diffScale + spc) * rad.blue,
  };
};

const applyClearcoat = (
  baseBrdf: RgbColor,
  angles: Readonly<{ nDotH: number; nDotV: number; nDotL: number; vDotH: number }>,
  material: MaterialDescriptor,
): RgbColor => {
  const coat = EffNumber.clamp(material.clearcoat, { minimum: ZERO, maximum: ONE });
  if (coat <= ZERO) {
    return baseBrdf;
  }
  const coatF = fresnelSchlick(angles.vDotH, { red: COAT_F0, green: COAT_F0, blue: COAT_F0 }).red;
  const coatSpec =
    coatF *
    ggxDistribution(angles.nDotH, material.clearcoatRoughness) *
    smithGgxCorrelated(angles.nDotV, angles.nDotL, material.clearcoatRoughness) *
    angles.nDotL;
  const baseAtten = ONE - coat * coatF;
  return {
    red: baseBrdf.red * baseAtten + coat * coatSpec,
    green: baseBrdf.green * baseAtten + coat * coatSpec,
    blue: baseBrdf.blue * baseAtten + coat * coatSpec,
  };
};

const shadeSpecularOrPbr = (
  rad: RgbColor,
  baseColor: RgbColor,
  spec: Readonly<{
    nDotL: number;
    lDir: Vec3;
    normal: Vec3;
    viewDir: Vec3;
    material: MaterialDescriptor;
  }>,
): RgbColor => {
  const halfVec = vec3Normalize(vec3Add(spec.lDir, spec.viewDir));
  const nDotH = Math.max(ZERO, vec3Dot(spec.normal, halfVec));
  if (spec.material.kind === "phong") {
    return shadePhong(rad, baseColor, {
      nDotL: spec.nDotL,
      nDotH,
      roughness: spec.material.roughness,
    });
  }
  const angles = {
    nDotH,
    nDotV: Math.max(MIN_EPS, vec3Dot(spec.normal, spec.viewDir)),
    nDotL: spec.nDotL,
    vDotH: Math.max(ZERO, vec3Dot(spec.viewDir, halfVec)),
  };
  const brdf = applyClearcoat(
    evaluatePbrBrdf(angles, baseColor, {
      roughness: spec.material.roughness,
      metalness: spec.material.metalness,
    }),
    angles,
    spec.material,
  );
  return { red: brdf.red * rad.red, green: brdf.green * rad.green, blue: brdf.blue * rad.blue };
};

const scaleRgb = (color: RgbColor, rad: RgbColor, factor: number): RgbColor => ({
  red: color.red * rad.red * factor,
  green: color.green * rad.green * factor,
  blue: color.blue * rad.blue * factor,
});

const shadeNonLambert = (
  irr: RgbColor,
  baseColor: RgbColor,
  ctx: Readonly<{
    nDotL: number;
    lDir: Vec3;
    normal: Vec3;
    viewDir: Vec3;
    material: MaterialDescriptor;
  }>,
): RgbColor => {
  const rad = {
    red: irr.red / ctx.nDotL,
    green: irr.green / ctx.nDotL,
    blue: irr.blue / ctx.nDotL,
  };
  if (ctx.material.kind === "toon") {
    return scaleRgb(baseColor, rad, toonFactor(ctx.nDotL));
  }
  return shadeSpecularOrPbr(rad, baseColor, ctx);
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

const shadeDirectLight = (
  light: LightDescriptor,
  baseColor: RgbColor,
  ctx: Readonly<{
    worldPos: Vec3;
    normal: Vec3;
    viewDir: Vec3;
    material: MaterialDescriptor;
    shadowMaps?: readonly HeadlessShadowMap[];
  }>,
): RgbColor => {
  const lDir = directLightDirection(light, ctx.worldPos);
  const nDotL = Math.max(ZERO, vec3Dot(ctx.normal, lDir));
  if (nDotL <= MIN_EPS) {
    return { red: ZERO, green: ZERO, blue: ZERO };
  }
  const vis = resolveLightShadowVis(light, ctx.worldPos, ctx.shadowMaps);
  const irr = evaluateLightContribution(light, ctx.worldPos, ctx.normal);
  let lit = shadeNonLambert(irr, baseColor, { ...ctx, nDotL, lDir });
  if (ctx.material.kind === "lambert") {
    lit = scaleRgb(baseColor, irr, ONE / Math.PI);
  }
  return { red: lit.red * vis, green: lit.green * vis, blue: lit.blue * vis };
};

const lightContrib = (
  light: LightDescriptor,
  baseColor: RgbColor,
  ctx: Readonly<{
    frag: FragmentInput;
    viewDir: Vec3;
    diffScale: number;
    shadowMaps?: readonly HeadlessShadowMap[];
  }>,
): RgbColor => {
  if (light.kind === "directional" || light.kind === "point" || light.kind === "spot") {
    let directCtx: Parameters<typeof shadeDirectLight>[2] = {
      worldPos: ctx.frag.worldPos,
      normal: ctx.frag.normal,
      viewDir: ctx.viewDir,
      material: ctx.frag.material,
    };
    if (Predicate.isNotUndefined(ctx.shadowMaps)) {
      directCtx = { ...directCtx, shadowMaps: ctx.shadowMaps };
    }
    return shadeDirectLight(light, baseColor, directCtx);
  }
  const env = evaluateLightContribution(light, ctx.frag.worldPos, ctx.frag.normal);
  return scaleRgb(baseColor, env, ctx.diffScale);
};

const evaluateLitColor = (frag: FragmentInput, baseColor: RgbColor, env: ShadingEnv): RgbColor => {
  const viewDir = vec3Normalize(vec3Sub(env.cameraPos, frag.worldPos));
  const diffScale = ONE - EffNumber.clamp(frag.material.metalness, { minimum: ZERO, maximum: ONE });
  let acc: RgbColor = {
    red: frag.material.emissive.red * frag.material.emissiveIntensity,
    green: frag.material.emissive.green * frag.material.emissiveIntensity,
    blue: frag.material.emissive.blue * frag.material.emissiveIntensity,
  };
  for (const light of env.lights) {
    let contribCtx: Parameters<typeof lightContrib>[2] = { frag, viewDir, diffScale };
    if (Predicate.isNotUndefined(env.shadowMaps)) {
      contribCtx = { ...contribCtx, shadowMaps: env.shadowMaps };
    }
    const contrib = lightContrib(light, baseColor, contribCtx);
    acc = {
      red: acc.red + contrib.red,
      green: acc.green + contrib.green,
      blue: acc.blue + contrib.blue,
    };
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
  const { kind } = frag.material;
  if (kind === "basic" || kind === "node" || kind === "line-basic" || kind === "line-dashed") {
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
