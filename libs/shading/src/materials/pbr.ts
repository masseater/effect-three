import {
  FIFTH_POWER,
  FOURTH_POWER,
  MIDPOINT,
  NOTHING,
  SMOOTH_SLOPE,
  SQUARED,
  STEP,
  TWICE,
  VEC2_SIZE,
  VEC4_SIZE,
  WHOLE,
} from "@effect-three/numbers";
import { Number as EffNumber } from "effect";

import type { RgbColor } from "#/types.ts";

import { sampleDfgLut } from "./dfg-lut.ts";

/** @hime5 effect-three.materials.pbr.min-roughness */
const MIN_ROUGHNESS = 0.045;

/** @hime5 effect-three.materials.pbr.min-sheen-roughness */
const MIN_SHEEN_ROUGHNESS = 0.0001;

/** @hime5 effect-three.materials.pbr.sheen-sin2h-min */
const SHEEN_SIN2H_MIN = 0.0078125;

/** @hime5 effect-three.materials.pbr.dielectric-f0 */
const DIELECTRIC_F0 = 0.04;

/** @hime5 effect-three.materials.pbr.schlick-square */
const SCHLICK_SQUARE = -5.55473;

/** @hime5 effect-three.materials.pbr.schlick-linear */
const SCHLICK_LINEAR = -6.98316;

/** @hime5 effect-three.materials.pbr.eps */
const PBR_EPS = 1e-6;

/** @hime5 effect-three.materials.pbr.irid-default-thickness */
const DEFAULT_IRID_THICKNESS_NM = 400;

/** @hime5 effect-three.materials.pbr.irid-smooth-max */
const IRID_SMOOTH_MAX = 0.03;

/** @hime5 effect-three.materials.pbr.irid-f0-max */
const IRID_F0_MAX = 0.9999;

/** @hime5 effect-three.materials.pbr.irid-r123-min */
const IRID_R123_MIN = 1e-5;

/** @hime5 effect-three.materials.pbr.irid-nm-to-m */
const NM_TO_M = 1e-9;

/** @hime5 effect-three.materials.pbr.irid-xyz-norm */
const IRID_XYZ_NORM = 1.0685e-7;

/** @hime5 effect-three.materials.pbr.irid-val-x */
const IRID_VAL_X = 5.4856e-13;

/** @hime5 effect-three.materials.pbr.irid-val-y */
const IRID_VAL_Y = 4.4201e-13;

/** @hime5 effect-three.materials.pbr.irid-val-z */
const IRID_VAL_Z = 5.2481e-13;

/** @hime5 effect-three.materials.pbr.irid-pos-x */
const IRID_POS_X = 1.681e6;

/** @hime5 effect-three.materials.pbr.irid-pos-y */
const IRID_POS_Y = 1.7953e6;

/** @hime5 effect-three.materials.pbr.irid-pos-z */
const IRID_POS_Z = 2.2084e6;

/** @hime5 effect-three.materials.pbr.irid-var-x */
const IRID_VAR_X = 4.3278e9;

/** @hime5 effect-three.materials.pbr.irid-var-y */
const IRID_VAR_Y = 9.3046e9;

/** @hime5 effect-three.materials.pbr.irid-var-z */
const IRID_VAR_Z = 6.6121e9;

/** @hime5 effect-three.materials.pbr.irid-val */
const IRID_VAL: readonly [number, number, number] = [IRID_VAL_X, IRID_VAL_Y, IRID_VAL_Z];

/** @hime5 effect-three.materials.pbr.irid-pos */
const IRID_POS: readonly [number, number, number] = [IRID_POS_X, IRID_POS_Y, IRID_POS_Z];

/** @hime5 effect-three.materials.pbr.irid-var */
const IRID_VAR: readonly [number, number, number] = [IRID_VAR_X, IRID_VAR_Y, IRID_VAR_Z];

/** @hime5 effect-three.materials.pbr.irid-x2-val */
const IRID_X2_VAL = 9.747e-14;

/** @hime5 effect-three.materials.pbr.irid-x2-pos */
const IRID_X2_POS = 2.2399e6;

/** @hime5 effect-three.materials.pbr.irid-x2-var */
const IRID_X2_VAR = 4.5282e9;

/** @hime5 effect-three.materials.pbr.xyz-rx */
const XYZ_RX = 3.2404542;

/** @hime5 effect-three.materials.pbr.xyz-ry */
const XYZ_RY = -1.5371385;

/** @hime5 effect-three.materials.pbr.xyz-rz */
const XYZ_RZ = -0.4985314;

/** @hime5 effect-three.materials.pbr.xyz-gx */
const XYZ_GX = -0.969266;

/** @hime5 effect-three.materials.pbr.xyz-gy */
const XYZ_GY = 1.8760108;

/** @hime5 effect-three.materials.pbr.xyz-gz */
const XYZ_GZ = 0.041556;

/** @hime5 effect-three.materials.pbr.xyz-bx */
const XYZ_BX = 0.0556434;

/** @hime5 effect-three.materials.pbr.xyz-by */
const XYZ_BY = -0.2040259;

/** @hime5 effect-three.materials.pbr.xyz-bz */
const XYZ_BZ = 1.0572252;

/** @hime5 effect-three.materials.pbr.dielectric-rgb */
const DIELECTRIC_RGB: RgbColor = {
  red: DIELECTRIC_F0,
  green: DIELECTRIC_F0,
  blue: DIELECTRIC_F0,
};

/** @hime5 effect-three.materials.pbr.white */
const WHITE_RGB: RgbColor = { red: 1, green: 1, blue: 1 };

const clampUnit = (val: number): number => EffNumber.clamp(val, { minimum: 0, maximum: 1 });

const clampRoughness = (roughness: number): number =>
  EffNumber.clamp(roughness, { minimum: MIN_ROUGHNESS, maximum: 1 });

const smoothstepUnit = (edge0: number, edge1: number, val: number): number => {
  const lin = clampUnit((val - edge0) / (edge1 - edge0));
  return lin * lin * (SMOOTH_SLOPE - TWICE * lin);
};

const schlickFactor = (cosTheta: number): number => {
  const cos = clampUnit(cosTheta);
  return SQUARED ** ((SCHLICK_SQUARE * cos + SCHLICK_LINEAR) * cos);
};

export const ggxDistribution = (nDotH: number, roughness: number): number => {
  const alpha = clampRoughness(roughness) ** SQUARED;
  const a2 = alpha * alpha;
  const clamped = clampUnit(nDotH);
  const denom = clamped * clamped * (a2 - STEP) + WHOLE;
  return a2 / (Math.PI * denom * denom);
};

export const anisotropicGgxD = (
  hVec: Readonly<{ tDotH: number; bDotH: number; nDotH: number }>,
  alphaX: number,
  alphaY: number,
): number => {
  const ax = Math.max(PBR_EPS, alphaX);
  const ay = Math.max(PBR_EPS, alphaY);
  const vx = ay * hVec.tDotH;
  const vy = ax * hVec.bDotH;
  const vz = ax * ay * hVec.nDotH;
  const normSq = vx * vx + vy * vy + vz * vz;
  const axy = ax * ay;
  const ratio = (axy * axy) / Math.max(PBR_EPS, normSq);
  return (ratio * ratio * axy) / Math.PI;
};

export const smithGgxCorrelated = (nDotV: number, nDotL: number, roughness: number): number => {
  const a2 = clampRoughness(roughness) ** FOURTH_POWER;
  const nv = clampUnit(nDotV);
  const nl = clampUnit(nDotL);
  const gv = nl * Math.sqrt(nv * nv * (WHOLE - a2) + a2);
  const gl = nv * Math.sqrt(nl * nl * (WHOLE - a2) + a2);
  return MIDPOINT / Math.max(PBR_EPS, gv + gl);
};

export const fresnelSchlick = (cosTheta: number, f0: RgbColor, f90 = WHOLE): RgbColor => {
  const factor = schlickFactor(cosTheta);
  return {
    red: f0.red + (f90 - f0.red) * factor,
    green: f0.green + (f90 - f0.green) * factor,
    blue: f0.blue + (f90 - f0.blue) * factor,
  };
};

export const fresnelSchlickRoughness = (
  cosTheta: number,
  f0: RgbColor,
  roughness: number,
): RgbColor => {
  const factor = (WHOLE - clampUnit(cosTheta)) ** FIFTH_POWER;
  const ceil = WHOLE - clampUnit(roughness);
  return {
    red: f0.red + (Math.max(ceil, f0.red) - f0.red) * factor,
    green: f0.green + (Math.max(ceil, f0.green) - f0.green) * factor,
    blue: f0.blue + (Math.max(ceil, f0.blue) - f0.blue) * factor,
  };
};

export const sheenCharlieD = (nDotH: number, roughness: number): number => {
  const safeR = EffNumber.clamp(roughness, { minimum: MIN_SHEEN_ROUGHNESS, maximum: 1 });
  const alpha = safeR * safeR;
  const invAlpha = WHOLE / alpha;
  const sin2h = Math.max(SHEEN_SIN2H_MIN, WHOLE - clampUnit(nDotH) ** SQUARED);
  return ((VEC2_SIZE + invAlpha) * sin2h ** (invAlpha * MIDPOINT)) / (TWICE * Math.PI);
};

export const sheenNeubeltV = (nDotV: number, nDotL: number): number => {
  const nv = clampUnit(nDotV);
  const nl = clampUnit(nDotL);
  return clampUnit(WHOLE / Math.max(PBR_EPS, VEC4_SIZE * (nl + nv - nl * nv)));
};

export const clearcoatLobe = (
  angles: Readonly<{ nDotH: number; nDotV: number; nDotL: number; vDotH?: number }>,
  clearcoat: number,
  roughness: number,
): number => {
  const ndf = ggxDistribution(angles.nDotH, roughness);
  const vis = smithGgxCorrelated(angles.nDotV, angles.nDotL, roughness);
  const dotVh = angles.vDotH ?? angles.nDotV;
  const fVal = DIELECTRIC_F0 + (WHOLE - DIELECTRIC_F0) * schlickFactor(dotVh);
  return clampUnit(clearcoat) * ndf * vis * fVal;
};

const iorToF0Scalar = (transmitted: number, incident: number): number =>
  ((transmitted - incident) / (transmitted + incident)) ** SQUARED;

const f0ToIorScalar = (f0Val: number): number => {
  const root = Math.sqrt(EffNumber.clamp(f0Val, { minimum: 0, maximum: IRID_F0_MAX }));
  return (STEP + root) / (WHOLE - root);
};

const evalSensitivityChannel = (opd: number, shift: number, idx: number): number => {
  const phase = TWICE * Math.PI * opd * NM_TO_M;
  const val = IRID_VAL[idx] ?? NOTHING;
  const pos = IRID_POS[idx] ?? NOTHING;
  const variance = IRID_VAR[idx] ?? WHOLE;
  const gauss =
    val *
    Math.sqrt(TWICE * Math.PI * variance) *
    Math.cos(pos * phase + shift) *
    Math.exp(-(phase * phase) * variance);
  if (idx !== NOTHING) {
    return gauss;
  }
  const extra =
    IRID_X2_VAL *
    Math.sqrt(TWICE * Math.PI * IRID_X2_VAR) *
    Math.cos(IRID_X2_POS * phase + shift) *
    Math.exp(-IRID_X2_VAR * phase * phase);
  return gauss + extra;
};

const evalSensitivity = (opd: number, shift: RgbColor): RgbColor => {
  const xVal = evalSensitivityChannel(opd, shift.red, NOTHING) / IRID_XYZ_NORM;
  const yVal = evalSensitivityChannel(opd, shift.green, WHOLE) / IRID_XYZ_NORM;
  const zVal = evalSensitivityChannel(opd, shift.blue, VEC2_SIZE) / IRID_XYZ_NORM;
  return {
    red: XYZ_RX * xVal + XYZ_RY * yVal + XYZ_RZ * zVal,
    green: XYZ_GX * xVal + XYZ_GY * yVal + XYZ_GZ * zVal,
    blue: XYZ_BX * xVal + XYZ_BY * yVal + XYZ_BZ * zVal,
  };
};

const scaleRgb = (color: RgbColor, factor: number): RgbColor => ({
  red: color.red * factor,
  green: color.green * factor,
  blue: color.blue * factor,
});

const iridSecondInterface = (
  eta2: number,
  cos2: number,
  baseF0Val: number,
): Readonly<{ r23: number; phi23: number }> => {
  const baseIor = f0ToIorScalar(baseF0Val);
  const r1Val = iorToF0Scalar(baseIor, eta2);
  let phi23 = 0;
  if (baseIor < eta2) {
    phi23 = Math.PI;
  }
  return { r23: r1Val + (WHOLE - r1Val) * schlickFactor(cos2), phi23 };
};

const iridRgbReflectance = (
  ctx: Readonly<{
    r12: number;
    t121: number;
    opd: number;
    phi21: number;
    eta2: number;
    cos2: number;
  }>,
  baseF0Val: number,
): RgbColor => {
  const second = iridSecondInterface(ctx.eta2, ctx.cos2, baseF0Val);
  const phi = ctx.phi21 + second.phi23;
  const r123 = EffNumber.clamp(ctx.r12 * second.r23, {
    minimum: IRID_R123_MIN,
    maximum: IRID_F0_MAX,
  });
  const root123 = Math.sqrt(r123);
  const rs = (ctx.t121 * ctx.t121 * second.r23) / (WHOLE - r123);
  const cm1 = (rs - ctx.t121) * root123;
  const cm2 = cm1 * root123;
  const sm1 = scaleRgb(evalSensitivity(ctx.opd, { red: phi, green: phi, blue: phi }), VEC2_SIZE);
  const sm2 = scaleRgb(
    evalSensitivity(TWICE * ctx.opd, { red: TWICE * phi, green: TWICE * phi, blue: TWICE * phi }),
    VEC2_SIZE,
  );
  return {
    red: Math.max(NOTHING, ctx.r12 + rs + cm1 * sm1.red + cm2 * sm2.red),
    green: Math.max(NOTHING, ctx.r12 + rs + cm1 * sm1.green + cm2 * sm2.green),
    blue: Math.max(NOTHING, ctx.r12 + rs + cm1 * sm1.blue + cm2 * sm2.blue),
  };
};

const iridFirstInterface = (
  cosTheta: number,
  eta2: number,
  cos2: number,
): Readonly<{
  r12: number;
  t121: number;
  opd: number;
  phi21: number;
  eta2: number;
  cos2: number;
}> => {
  const r0 = iorToF0Scalar(eta2, WHOLE);
  const r12 = r0 + (WHOLE - r0) * schlickFactor(cosTheta);
  let phi21 = Math.PI;
  if (eta2 < WHOLE) {
    phi21 = NOTHING;
  }
  return {
    r12,
    t121: WHOLE - r12,
    opd: TWICE * eta2 * DEFAULT_IRID_THICKNESS_NM * cos2,
    phi21,
    eta2,
    cos2,
  };
};

const blendIridescence = (cosTheta: number, eta2: number, cos2: number): RgbColor =>
  iridRgbReflectance(iridFirstInterface(cosTheta, eta2, cos2), DIELECTRIC_F0);

const mixRgb = (first: RgbColor, second: RgbColor, weight: number): RgbColor => ({
  red: first.red + (second.red - first.red) * weight,
  green: first.green + (second.green - first.green) * weight,
  blue: first.blue + (second.blue - first.blue) * weight,
});

export const iridescenceFresnel = (
  cosTheta: number,
  ior: number,
  iridescence: number,
): RgbColor => {
  const weight = clampUnit(iridescence);
  if (weight <= NOTHING) {
    const f0Val = iorToF0Scalar(ior, WHOLE);
    return fresnelSchlick(cosTheta, { red: f0Val, green: f0Val, blue: f0Val });
  }
  const eta2 =
    WHOLE + (ior - STEP) * smoothstepUnit(NOTHING, IRID_SMOOTH_MAX, DEFAULT_IRID_THICKNESS_NM);
  const cos2Sq = WHOLE - (WHOLE / eta2) ** SQUARED * (WHOLE - clampUnit(cosTheta) ** SQUARED);
  if (cos2Sq < NOTHING) {
    return WHITE_RGB;
  }
  const baseF = fresnelSchlick(cosTheta, {
    red: DIELECTRIC_F0,
    green: DIELECTRIC_F0,
    blue: DIELECTRIC_F0,
  });
  return mixRgb(baseF, blendIridescence(cosTheta, eta2, Math.sqrt(cos2Sq)), weight);
};

export const transmissionAttenuation = (distance: number, attenuationDist: number): number => {
  if (!Number.isFinite(attenuationDist) || attenuationDist <= NOTHING) {
    return WHOLE;
  }
  return Math.exp(-Math.max(NOTHING, distance) / attenuationDist);
};

export const transmissionAttenuationRgb = (
  distance: number,
  attenuationDist: number,
  color: RgbColor,
): RgbColor => {
  if (!Number.isFinite(attenuationDist) || attenuationDist <= NOTHING) {
    return WHITE_RGB;
  }
  const safeDist = Math.max(NOTHING, distance);
  const channel = (val: number): number => {
    const safe = Math.max(PBR_EPS, val);
    return Math.exp((Math.log(safe) / attenuationDist) * safeDist);
  };
  return { red: channel(color.red), green: channel(color.green), blue: channel(color.blue) };
};

const ggxLobe = (
  angles: Readonly<{ nDotH: number; nDotV: number; nDotL: number }>,
  roughness: number,
): number =>
  ggxDistribution(angles.nDotH, roughness) *
  smithGgxCorrelated(angles.nDotV, angles.nDotL, roughness);

const scatterBoost = (nDotV: number, roughness: number): number => {
  const dfg = sampleDfgLut(nDotV, roughness);
  return WHOLE / (dfg.scale + dfg.bias) - STEP;
};

const mixMetalF0 = (baseColor: RgbColor, metal: number): RgbColor => ({
  red: DIELECTRIC_F0 + (baseColor.red - DIELECTRIC_F0) * metal,
  green: DIELECTRIC_F0 + (baseColor.green - DIELECTRIC_F0) * metal,
  blue: DIELECTRIC_F0 + (baseColor.blue - DIELECTRIC_F0) * metal,
});

export const evaluatePbrBrdf = (
  angles: Readonly<{ nDotH: number; nDotV: number; nDotL: number; vDotH?: number }>,
  baseColor: RgbColor,
  params: Readonly<{ roughness: number; metalness: number }>,
): RgbColor => {
  const metal = clampUnit(params.metalness);
  const f0 = mixMetalF0(baseColor, metal);
  const boost = scatterBoost(angles.nDotV, params.roughness);
  const nl = clampUnit(angles.nDotL);
  const cosVh = angles.vDotH ?? angles.nDotV;
  const dielectric = fresnelSchlick(cosVh, DIELECTRIC_RGB).red;
  const fresnel = fresnelSchlick(cosVh, f0);
  const spec = ggxLobe(angles, params.roughness) * nl;
  const diffScale = ((WHOLE - metal) / Math.PI) * nl * (WHOLE - dielectric);
  return {
    red: baseColor.red * diffScale + fresnel.red * spec * (f0.red * boost + STEP),
    green: baseColor.green * diffScale + fresnel.green * spec * (f0.green * boost + STEP),
    blue: baseColor.blue * diffScale + fresnel.blue * spec * (f0.blue * boost + STEP),
  };
};
