import {
  EIGHT,
  FIVE,
  FOUR,
  HALF,
  ONE,
  SEVEN,
  SIX,
  THREE,
  TWO,
  ZERO,
} from "@effect-three/core/numbers";
import {
  vec3Cross,
  vec3Dot,
  vec3Length,
  vec3Normalize,
  vec3Scale,
  vec3Sub,
} from "@effect-three/math/math";
import { Array as EffArray, Number as EffNumber } from "effect";

import type { FogDescriptor, LightDescriptor, RgbColor, Vec3 } from "#/types.ts";

/** @hime5 effect-three.lights.evaluation.csm-lambda */
const DEFAULT_CSM_LAMBDA = 0.5;

/** @hime5 effect-three.lights.evaluation.ltc-eps */
const LIGHT_EPS = 1e-6;

/** @hime5 effect-three.lights.evaluation.dist-floor */
const MIN_DIST_ATTEN_DENOM = 0.01;

/** @hime5 effect-three.lights.evaluation.ltc-a0 */
const LTC_A0 = 0.8543985;

/** @hime5 effect-three.lights.evaluation.ltc-a1 */
const LTC_A1 = 0.4965155;

/** @hime5 effect-three.lights.evaluation.ltc-a2 */
const LTC_A2 = 0.0145206;

/** @hime5 effect-three.lights.evaluation.ltc-b0 */
const LTC_B0 = 3.417594;

/** @hime5 effect-three.lights.evaluation.ltc-b1 */
const LTC_B1 = 4.1616724;

/** @hime5 effect-three.lights.evaluation.ltc-edge-eps */
const LTC_EDGE_EPS = 1e-7;

/** @hime5 effect-three.lights.evaluation.axis-nudge */
const AXIS_NUDGE = 0.0001;

/** @hime5 effect-three.lights.evaluation.max-distance-exp */
const DIST_FALLOFF_POW = 4;

/** @hime5 effect-three.lights.evaluation.sh-irr-c0 */
const SH_IRR_C0 = 0.886227;

/** @hime5 effect-three.lights.evaluation.sh-irr-c1-base */
const SH_IRR_C1_BASE = 0.511664;

/** @hime5 effect-three.lights.evaluation.sh-irr-c1 */
const SH_IRR_C1 = TWO * SH_IRR_C1_BASE;

/** @hime5 effect-three.lights.evaluation.sh-irr-c2-base */
const SH_IRR_C2_BASE = 0.429043;

/** @hime5 effect-three.lights.evaluation.sh-irr-c2 */
const SH_IRR_C2 = TWO * SH_IRR_C2_BASE;

/** @hime5 effect-three.lights.evaluation.sh-irr-c3 */
const SH_IRR_C3 = 0.743125;

/** @hime5 effect-three.lights.evaluation.sh-irr-c3-bias */
const SH_IRR_C3_BIAS = 0.247708;

/** @hime5 effect-three.lights.evaluation.sh-irr-c4 */
const SH_IRR_C4 = 0.429043;

const shTriplet = (coeffs: readonly number[], band: number): RgbColor => {
  const base = band * THREE;
  return {
    red: coeffs[base] ?? ZERO,
    green: coeffs[base + ONE] ?? ZERO,
    blue: coeffs[base + TWO] ?? ZERO,
  };
};

const addScaledRgb = (acc: RgbColor, color: RgbColor, scale: number): RgbColor => ({
  red: acc.red + color.red * scale,
  green: acc.green + color.green * scale,
  blue: acc.blue + color.blue * scale,
});

export const evaluateFogFactor = (descriptor: FogDescriptor, depth: number): number => {
  const safeDepth = Math.max(ZERO, depth);
  if (descriptor.kind === "linear") {
    const span = descriptor.far - descriptor.near;
    if (Math.abs(span) <= LIGHT_EPS) {
      return ONE;
    }
    const lin = EffNumber.clamp((safeDepth - descriptor.near) / span, {
      minimum: ZERO,
      maximum: ONE,
    });
    return lin * lin * (THREE - TWO * lin);
  }
  const term = descriptor.density * safeDepth;
  return ONE - Math.exp(-(term * term));
};

export const distanceAttenuation = (
  distance: number,
  maxDistance: number,
  decay: number,
): number => {
  const safeDist = Math.max(ZERO, distance);
  let atten = ONE;
  if (decay !== ZERO) {
    atten = ONE / Math.max(safeDist ** decay, MIN_DIST_ATTEN_DENOM);
  }
  if (maxDistance <= ZERO) {
    return atten;
  }
  const ratio = safeDist / maxDistance;
  const windowFactor = Math.max(ZERO, ONE - ratio ** DIST_FALLOFF_POW);
  return atten * windowFactor * windowFactor;
};

export const spotAttenuation = (cosAngle: number, angle: number, penumbra: number): number => {
  const cosOuter = Math.cos(angle);
  const cosInner = Math.cos(
    angle * (ONE - EffNumber.clamp(penumbra, { minimum: ZERO, maximum: ONE })),
  );
  const span = Math.max(LIGHT_EPS, cosInner - cosOuter);
  const linear = EffNumber.clamp((cosAngle - cosOuter) / span, { minimum: ZERO, maximum: ONE });
  return linear * linear * (THREE - TWO * linear);
};

export const evaluateLightProbeSh3 = (light: LightDescriptor, normal: Vec3): RgbColor => {
  const unit = vec3Normalize(normal);
  const coeffs = light.shCoefficients;
  const weights: readonly number[] = [
    SH_IRR_C0,
    SH_IRR_C1 * unit.y,
    SH_IRR_C1 * unit.zz,
    SH_IRR_C1 * unit.x,
    SH_IRR_C2 * unit.x * unit.y,
    SH_IRR_C2 * unit.y * unit.zz,
    SH_IRR_C3 * unit.zz * unit.zz - SH_IRR_C3_BIAS,
    SH_IRR_C2 * unit.x * unit.zz,
    SH_IRR_C4 * (unit.x * unit.x - unit.y * unit.y),
  ];
  const bands: readonly number[] = [ZERO, ONE, TWO, THREE, FOUR, FIVE, SIX, SEVEN, EIGHT];
  let acc: RgbColor = { red: ZERO, green: ZERO, blue: ZERO };
  for (const band of bands) {
    acc = addScaledRgb(acc, shTriplet(coeffs, band), weights[band] ?? ZERO);
  }
  return {
    red: acc.red * light.intensity,
    green: acc.green * light.intensity,
    blue: acc.blue * light.intensity,
  };
};

const ltcEdgeVectorFormFactor = (first: Vec3, second: Vec3): Vec3 => {
  const dotVal = vec3Dot(first, second);
  const absDot = Math.abs(dotVal);
  const num = LTC_A0 + (LTC_A1 + LTC_A2 * absDot) * absDot;
  const den = LTC_B0 + (LTC_B1 + absDot) * absDot;
  const ratio = num / den;
  let thetaSin = ratio;
  if (dotVal <= ZERO) {
    thetaSin = HALF / Math.sqrt(Math.max(ONE - dotVal * dotVal, LTC_EDGE_EPS)) - ratio;
  }
  const cross = vec3Cross(first, second);
  return { x: cross.x * thetaSin, y: cross.y * thetaSin, zz: cross.zz * thetaSin };
};

const nudgedAxis = (toward: Vec3, up: Vec3): Vec3 => {
  if (vec3Length(vec3Cross(up, toward)) > ZERO) {
    return toward;
  }
  if (Math.abs(up.zz) === ONE) {
    return vec3Normalize({ ...toward, x: toward.x + AXIS_NUDGE });
  }
  return vec3Normalize({ ...toward, zz: toward.zz + AXIS_NUDGE });
};

const rectLightBasis = (light: LightDescriptor): Readonly<{ right: Vec3; up: Vec3; fwd: Vec3 }> => {
  const away = nudgedAxis(vec3Normalize(vec3Sub(light.position, light.target)), light.up);
  const right = vec3Normalize(vec3Cross(light.up, away));
  return { right, up: vec3Cross(away, right), fwd: vec3Scale(away, -ONE) };
};

export const areaLightSides = (light: LightDescriptor): Readonly<{ width: Vec3; height: Vec3 }> => {
  const { right, up } = rectLightBasis(light);
  return {
    width: vec3Scale(right, light.width * HALF),
    height: vec3Scale(up, light.height * HALF),
  };
};

const rectCorner = (
  center: Vec3,
  offset: Readonly<{ rx: number; uy: number }>,
  basis: Readonly<{ right: Vec3; up: Vec3 }>,
): Vec3 => ({
  x: center.x + basis.right.x * offset.rx + basis.up.x * offset.uy,
  y: center.y + basis.right.y * offset.rx + basis.up.y * offset.uy,
  zz: center.zz + basis.right.zz * offset.rx + basis.up.zz * offset.uy,
});

const rectRays = (light: LightDescriptor, surfacePos: Vec3): readonly Vec3[] => {
  const basis = rectLightBasis(light);
  const hw = light.width * HALF;
  const hh = light.height * HALF;
  const rel = vec3Sub(light.position, surfacePos);
  return [
    rectCorner(rel, { rx: -hw, uy: -hh }, basis),
    rectCorner(rel, { rx: hw, uy: -hh }, basis),
    rectCorner(rel, { rx: hw, uy: hh }, basis),
    rectCorner(rel, { rx: -hw, uy: hh }, basis),
  ];
};

const sumVec3 = (items: readonly Vec3[]): Vec3 => {
  let acc: Vec3 = { x: ZERO, y: ZERO, zz: ZERO };
  for (const item of items) {
    acc = { x: acc.x + item.x, y: acc.y + item.y, zz: acc.zz + item.zz };
  }
  return acc;
};

/** @hime5 effect-three.lights.evaluation.area-lobe */
export interface AreaLobe {
  readonly axis: Vec3;
  readonly turn: (ray: Vec3) => Vec3;
}

export const evaluateAreaLobe = (
  light: LightDescriptor,
  surfacePos: Vec3,
  { axis, turn }: AreaLobe,
): number => {
  if (vec3Dot(rectLightBasis(light).fwd, vec3Sub(surfacePos, light.position)) < ZERO) {
    return ZERO;
  }
  const rays = EffArray.map((ray: Vec3) => vec3Normalize(turn(ray)))(rectRays(light, surfacePos));
  const edges: Vec3[] = [];
  for (const [index, ray] of rays.entries()) {
    edges.push(ltcEdgeVectorFormFactor(ray, rays[(index + ONE) % rays.length] ?? ray));
  }
  const form = sumVec3(edges);
  const reach = vec3Length(form);
  return Math.max(ZERO, (reach * reach + vec3Dot(form, axis)) / (reach + ONE));
};

export const evaluateRectAreaLtc = (
  light: LightDescriptor,
  surfacePos: Vec3,
  surfaceNormal: Vec3,
): RgbColor => {
  const lobe = { axis: vec3Normalize(surfaceNormal), turn: (ray: Vec3): Vec3 => ray };
  const factor = evaluateAreaLobe(light, surfacePos, lobe) * light.intensity;
  return {
    red: light.color.red * factor,
    green: light.color.green * factor,
    blue: light.color.blue * factor,
  };
};

const directionalIrradiance = (light: LightDescriptor, normal: Vec3): RgbColor => {
  const dir = vec3Normalize(vec3Sub(light.position, light.target));
  const factor = Math.max(ZERO, vec3Dot(vec3Normalize(normal), dir)) * light.intensity;
  return {
    red: light.color.red * factor,
    green: light.color.green * factor,
    blue: light.color.blue * factor,
  };
};

const pointLikeIrradiance = (light: LightDescriptor, surfacePos: Vec3, normal: Vec3): RgbColor => {
  const delta = vec3Sub(light.position, surfacePos);
  const dist = vec3Length(delta);
  const dir = vec3Normalize(delta);
  let atten = distanceAttenuation(dist, light.distance, light.decay);
  if (light.kind === "spot") {
    const axis = vec3Normalize(vec3Sub(light.position, light.target));
    atten *= spotAttenuation(vec3Dot(dir, axis), light.angle, light.penumbra);
  }
  const factor = Math.max(ZERO, vec3Dot(vec3Normalize(normal), dir)) * light.intensity * atten;
  return {
    red: light.color.red * factor,
    green: light.color.green * factor,
    blue: light.color.blue * factor,
  };
};

export const evaluateLightContribution = (
  light: LightDescriptor,
  surfacePos: Vec3,
  surfaceNormal: Vec3,
): RgbColor => {
  switch (light.kind) {
    case "ambient": {
      return {
        red: light.color.red * light.intensity,
        green: light.color.green * light.intensity,
        blue: light.color.blue * light.intensity,
      };
    }
    case "hemisphere": {
      const weight =
        (vec3Dot(vec3Normalize(surfaceNormal), vec3Normalize(light.position)) + ONE) / TWO;
      const inv = ONE - weight;
      return {
        red: (light.color.red * weight + light.groundColor.red * inv) * light.intensity,
        green: (light.color.green * weight + light.groundColor.green * inv) * light.intensity,
        blue: (light.color.blue * weight + light.groundColor.blue * inv) * light.intensity,
      };
    }
    case "directional": {
      return directionalIrradiance(light, surfaceNormal);
    }
    case "point":
    case "spot": {
      return pointLikeIrradiance(light, surfacePos, surfaceNormal);
    }
    case "rect-area": {
      return evaluateRectAreaLtc(light, surfacePos, surfaceNormal);
    }
    case "probe": {
      return evaluateLightProbeSh3(light, surfaceNormal);
    }
    default: {
      return { red: ZERO, green: ZERO, blue: ZERO };
    }
  }
};

const csmSplitAt = (
  safeNear: number,
  far: number,
  params: Readonly<{ frac: number; ratio: number; lambda: number }>,
): number => {
  const logSplit = safeNear * params.ratio ** params.frac;
  const linSplit = safeNear + (far - safeNear) * params.frac;
  return params.lambda * logSplit + (ONE - params.lambda) * linSplit;
};

export const computeCsmSplits = (
  near: number,
  far: number,
  options: Readonly<{ cascades: number; lambda?: number }>,
): readonly number[] => {
  const count = Math.max(ONE, Math.trunc(options.cascades));
  const lambda = EffNumber.clamp(options.lambda ?? DEFAULT_CSM_LAMBDA, {
    minimum: ZERO,
    maximum: ONE,
  });
  const safeNear = Math.max(LIGHT_EPS, near);
  const ratio = Math.max(ONE, far / safeNear);
  const splits: number[] = [];
  for (let step = ONE; step <= count; step += ONE) {
    splits.push(csmSplitAt(safeNear, far, { frac: step / count, ratio, lambda }));
  }
  return splits;
};
