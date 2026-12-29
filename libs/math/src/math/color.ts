import {
  BYTE_MAX,
  BYTE_MOD,
  FIFTEEN,
  FOUR,
  HALF,
  HEX_RED_DIV,
  LINEAR_TO_SRGB_THRESHOLD,
  ONE,
  SIX,
  SIXTEEN,
  SRGB_GAMMA,
  SRGB_OFFSET,
  SRGB_SCALE,
  SRGB_SLOPE,
  SRGB_TO_LINEAR_THRESHOLD,
  THREE,
  TWO,
  ZERO,
} from "@effect-three/core/numbers";
import { Option, Predicate, String as EffString } from "effect";

import { clamp, euclideanModulo } from "./utils.ts";

/** @hime5 effect-three.math.color.hex-pattern */
const CSS_HEX_PATTERN = /^#?(?<digits>[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/u;

/** @hime5 effect-three.math.color.hsl-third */
const HSL_THIRD = ONE / THREE;

/** @hime5 effect-three.math.color.hsl-two-thirds */
const HSL_TWO_THIRDS = TWO / THREE;

/** @hime5 effect-three.math.color.hsl-sixth */
const HSL_SIXTH = ONE / SIX;

/** @hime5 effect-three.math.color.p3-rr */
const P3_TO_SRGB_RR = 1.2249401;

/** @hime5 effect-three.math.color.p3-rg */
const P3_TO_SRGB_RG = -0.2249402;

/** @hime5 effect-three.math.color.p3-gr */
const P3_TO_SRGB_GR = -0.0420569;

/** @hime5 effect-three.math.color.p3-gg */
const P3_TO_SRGB_GG = 1.0420571;

/** @hime5 effect-three.math.color.p3-br */
const P3_TO_SRGB_BR = -0.0196376;

/** @hime5 effect-three.math.color.p3-bg */
const P3_TO_SRGB_BG = -0.0786361;

/** @hime5 effect-three.math.color.p3-bb */
const P3_TO_SRGB_BB = 1.0982735;

/** @hime5 effect-three.math.color.srgb-rr */
const SRGB_TO_P3_RR = 0.8224621;

/** @hime5 effect-three.math.color.srgb-rg */
const SRGB_TO_P3_RG = 0.177538;

/** @hime5 effect-three.math.color.srgb-gr */
const SRGB_TO_P3_GR = 0.0331941;

/** @hime5 effect-three.math.color.srgb-gg */
const SRGB_TO_P3_GG = 0.9668058;

/** @hime5 effect-three.math.color.srgb-br */
const SRGB_TO_P3_BR = 0.0170827;

/** @hime5 effect-three.math.color.srgb-bg */
const SRGB_TO_P3_BG = 0.0723974;

/** @hime5 effect-three.math.color.srgb-bb */
const SRGB_TO_P3_BB = 0.9105199;

/** @hime5 effect-three.math.color.p3-to-srgb */
const P3_TO_LINEAR_SRGB: readonly number[] = [
  P3_TO_SRGB_RR,
  P3_TO_SRGB_RG,
  ZERO,
  P3_TO_SRGB_GR,
  P3_TO_SRGB_GG,
  ZERO,
  P3_TO_SRGB_BR,
  P3_TO_SRGB_BG,
  P3_TO_SRGB_BB,
];

/** @hime5 effect-three.math.color.srgb-to-p3 */
const LINEAR_SRGB_TO_P3: readonly number[] = [
  SRGB_TO_P3_RR,
  SRGB_TO_P3_RG,
  ZERO,
  SRGB_TO_P3_GR,
  SRGB_TO_P3_GG,
  ZERO,
  SRGB_TO_P3_BR,
  SRGB_TO_P3_BG,
  SRGB_TO_P3_BB,
];

/** @hime5 effect-three.math.color.color */
export interface Color {
  readonly red: number;
  readonly green: number;
  readonly blue: number;
}

export const color = (red = ONE, green = ONE, blue = ONE): Color => ({ red, green, blue });

export const srgbToLinear = (channel: number): number => {
  if (channel < SRGB_TO_LINEAR_THRESHOLD) {
    return channel * (ONE / SRGB_SLOPE);
  }
  return ((channel + SRGB_OFFSET) / SRGB_SCALE) ** SRGB_GAMMA;
};

export const linearToSrgb = (channel: number): number => {
  if (channel < LINEAR_TO_SRGB_THRESHOLD) {
    return channel * SRGB_SLOPE;
  }
  return SRGB_SCALE * channel ** (ONE / SRGB_GAMMA) - SRGB_OFFSET;
};

export const colorFromHex = (hex: number): Color => {
  const value = Math.floor(hex);
  const red = (Math.floor(value / HEX_RED_DIV) % BYTE_MOD) / BYTE_MAX;
  const green = (Math.floor(value / BYTE_MOD) % BYTE_MOD) / BYTE_MAX;
  const blue = (value % BYTE_MOD) / BYTE_MAX;
  return { red: srgbToLinear(red), green: srgbToLinear(green), blue: srgbToLinear(blue) };
};

const parseHexNibble = (digits: string, index: number): number => {
  const ch = EffString.charAt(digits, index).pipe(Option.getOrElse(() => "0"));
  return srgbToLinear(Number.parseInt(ch, SIXTEEN) / FIFTEEN);
};

export const colorFromCssHex = (hexStr: string): Color => {
  const matched = CSS_HEX_PATTERN.exec(EffString.trim(hexStr));
  if (Predicate.isNull(matched)) {
    return color(ZERO, ZERO, ZERO);
  }
  const digits = matched[ONE];
  if (Predicate.isUndefined(digits)) {
    return color(ZERO, ZERO, ZERO);
  }
  if (digits.length === THREE) {
    return {
      red: parseHexNibble(digits, ZERO),
      green: parseHexNibble(digits, ONE),
      blue: parseHexNibble(digits, TWO),
    };
  }
  return colorFromHex(Number.parseInt(digits, SIXTEEN));
};

export const colorConvertLinearToSrgb = (value: Color): Color => ({
  red: linearToSrgb(value.red),
  green: linearToSrgb(value.green),
  blue: linearToSrgb(value.blue),
});

export const colorScale = (value: Color, scalar: number): Color => ({
  red: value.red * scalar,
  green: value.green * scalar,
  blue: value.blue * scalar,
});

export const colorToHex = (value: Color): number => {
  const red = Math.round(clamp(linearToSrgb(value.red), ZERO, ONE) * BYTE_MAX);
  const green = Math.round(clamp(linearToSrgb(value.green), ZERO, ONE) * BYTE_MAX);
  const blue = Math.round(clamp(linearToSrgb(value.blue), ZERO, ONE) * BYTE_MAX);
  return red * HEX_RED_DIV + green * BYTE_MOD + blue;
};

const colorRowDot = (matrix: readonly number[], rowOffset: number, value: Color): number =>
  (matrix[rowOffset] ?? ZERO) * value.red +
  (matrix[rowOffset + ONE] ?? ZERO) * value.green +
  (matrix[rowOffset + TWO] ?? ZERO) * value.blue;

const applyColorMatrix = (matrix: readonly number[], value: Color): Color => ({
  red: colorRowDot(matrix, ZERO, value),
  green: colorRowDot(matrix, THREE, value),
  blue: colorRowDot(matrix, SIX, value),
});

export const colorFromDisplayP3 = (value: Color): Color =>
  applyColorMatrix(P3_TO_LINEAR_SRGB, {
    red: srgbToLinear(value.red),
    green: srgbToLinear(value.green),
    blue: srgbToLinear(value.blue),
  });

export const colorToDisplayP3 = (value: Color): Color => {
  const mapped = applyColorMatrix(LINEAR_SRGB_TO_P3, value);
  return {
    red: linearToSrgb(mapped.red),
    green: linearToSrgb(mapped.green),
    blue: linearToSrgb(mapped.blue),
  };
};

const wrapUnit = (offset: number): number => {
  if (offset < ZERO) {
    return offset + ONE;
  }
  if (offset > ONE) {
    return offset - ONE;
  }
  return offset;
};

const hueToRgb = (low: number, high: number, offset: number): number => {
  const hue = wrapUnit(offset);
  if (hue < HSL_SIXTH) {
    return low + (high - low) * SIX * hue;
  }
  if (hue < HALF) {
    return high;
  }
  if (hue < HSL_TWO_THIRDS) {
    return low + (high - low) * SIX * (HSL_TWO_THIRDS - hue);
  }
  return low;
};

const hslHigh = (lit: number, sat: number): number => {
  if (lit <= HALF) {
    return lit * (ONE + sat);
  }
  return lit + sat - lit * sat;
};

export const colorFromHsl = (hue: number, saturation: number, lightness: number): Color => {
  const normHue = euclideanModulo(hue, ONE);
  const sat = clamp(saturation, ZERO, ONE);
  const lit = clamp(lightness, ZERO, ONE);
  if (sat === ZERO) {
    return { red: lit, green: lit, blue: lit };
  }
  const high = hslHigh(lit, sat);
  const low = TWO * lit - high;
  return {
    red: hueToRgb(low, high, normHue + HSL_THIRD),
    green: hueToRgb(low, high, normHue),
    blue: hueToRgb(low, high, normHue - HSL_THIRD),
  };
};

const hslSaturation = (
  delta: number,
  bounds: Readonly<{ maxVal: number; minVal: number }>,
  lightness: number,
): number => {
  if (lightness <= HALF) {
    return delta / (bounds.maxVal + bounds.minVal);
  }
  return delta / (TWO - bounds.maxVal - bounds.minVal);
};

const hslHue = (value: Color, maxVal: number, delta: number): number => {
  if (maxVal === value.red) {
    let wrap = ZERO;
    if (value.green < value.blue) {
      wrap = SIX;
    }
    return (value.green - value.blue) / delta + wrap;
  }
  if (maxVal === value.green) {
    return (value.blue - value.red) / delta + TWO;
  }
  return (value.red - value.green) / delta + FOUR;
};

export const colorToHsl = (
  value: Color,
): Readonly<{ hue: number; saturation: number; lightness: number }> => {
  const maxVal = Math.max(value.red, value.green, value.blue);
  const minVal = Math.min(value.red, value.green, value.blue);
  const lightness = (minVal + maxVal) * HALF;
  if (minVal === maxVal) {
    return { hue: ZERO, saturation: ZERO, lightness };
  }
  const delta = maxVal - minVal;
  return {
    hue: hslHue(value, maxVal, delta) / SIX,
    saturation: hslSaturation(delta, { maxVal, minVal }, lightness),
    lightness,
  };
};

export const colorLerp = (first: Color, second: Color, alpha: number): Color => ({
  red: first.red + (second.red - first.red) * alpha,
  green: first.green + (second.green - first.green) * alpha,
  blue: first.blue + (second.blue - first.blue) * alpha,
});
