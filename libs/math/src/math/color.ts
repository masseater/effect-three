import {
  BYTE_MAX,
  BYTE_MOD,
  CUBE_FACES,
  HEX_DIGIT_MAX,
  HEX_RADIX,
  HEX_RED_DIV,
  LINEAR_TO_SRGB_THRESHOLD,
  MIDPOINT,
  NOTHING,
  SRGB_GAMMA,
  SRGB_OFFSET,
  SRGB_SCALE,
  SRGB_SLOPE,
  SRGB_TO_LINEAR_THRESHOLD,
  STEP,
  TWICE,
  VEC3_SIZE,
  WHOLE,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Option, Predicate, String as EffString } from "effect";

import { clamp, euclideanModulo } from "./utils.ts";

/** @hime5 effect-three.math.color.hex-pattern */
const CSS_HEX_PATTERN = /^#?(?<digits>[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/u;

/** @hime5 effect-three.math.color.srgb-encode-power */
const SRGB_ENCODE_POWER = 0.41666;

/** @hime5 effect-three.math.color.hsl-third */
const HSL_THIRD = WHOLE / VEC3_SIZE;

/** @hime5 effect-three.math.color.hsl-two-thirds */
const HSL_TWO_THIRDS = TWICE / VEC3_SIZE;

/** @hime5 effect-three.math.color.hsl-sixth */
const HSL_SIXTH = WHOLE / CUBE_FACES;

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
  NOTHING,
  P3_TO_SRGB_GR,
  P3_TO_SRGB_GG,
  NOTHING,
  P3_TO_SRGB_BR,
  P3_TO_SRGB_BG,
  P3_TO_SRGB_BB,
];

/** @hime5 effect-three.math.color.srgb-to-p3 */
const LINEAR_SRGB_TO_P3: readonly number[] = [
  SRGB_TO_P3_RR,
  SRGB_TO_P3_RG,
  NOTHING,
  SRGB_TO_P3_GR,
  SRGB_TO_P3_GG,
  NOTHING,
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

export const color = (red = WHOLE, green = WHOLE, blue = WHOLE): Color => ({ red, green, blue });

export const srgbToLinear = (channel: number): number => {
  if (channel < SRGB_TO_LINEAR_THRESHOLD) {
    return channel * (WHOLE / SRGB_SLOPE);
  }
  return ((channel + SRGB_OFFSET) / SRGB_SCALE) ** SRGB_GAMMA;
};

export const linearToSrgb = (channel: number): number => {
  if (channel < LINEAR_TO_SRGB_THRESHOLD) {
    return channel * SRGB_SLOPE;
  }
  return SRGB_SCALE * channel ** SRGB_ENCODE_POWER - SRGB_OFFSET;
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
  return srgbToLinear(Number.parseInt(ch, HEX_RADIX) / HEX_DIGIT_MAX);
};

export const colorFromCssHex = (hexStr: string): Color => {
  const matched = CSS_HEX_PATTERN.exec(EffString.trim(hexStr));
  if (Predicate.isNull(matched)) {
    return color(NOTHING, NOTHING, NOTHING);
  }
  const digits = matched[Y_OFFSET];
  if (Predicate.isUndefined(digits)) {
    return color(NOTHING, NOTHING, NOTHING);
  }
  if (digits.length === VEC3_SIZE) {
    return {
      red: parseHexNibble(digits, X_OFFSET),
      green: parseHexNibble(digits, Y_OFFSET),
      blue: parseHexNibble(digits, Z_OFFSET),
    };
  }
  return colorFromHex(Number.parseInt(digits, HEX_RADIX));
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
  const red = Math.round(clamp(linearToSrgb(value.red), NOTHING, WHOLE) * BYTE_MAX);
  const green = Math.round(clamp(linearToSrgb(value.green), NOTHING, WHOLE) * BYTE_MAX);
  const blue = Math.round(clamp(linearToSrgb(value.blue), NOTHING, WHOLE) * BYTE_MAX);
  return red * HEX_RED_DIV + green * BYTE_MOD + blue;
};

const colorRowDot = (matrix: readonly number[], rowOffset: number, value: Color): number =>
  (matrix[rowOffset] ?? NOTHING) * value.red +
  (matrix[rowOffset + Y_OFFSET] ?? NOTHING) * value.green +
  (matrix[rowOffset + Z_OFFSET] ?? NOTHING) * value.blue;

const applyColorMatrix = (matrix: readonly number[], value: Color): Color => ({
  red: colorRowDot(matrix, X_OFFSET, value),
  green: colorRowDot(matrix, W_OFFSET, value),
  blue: colorRowDot(matrix, CUBE_FACES, value),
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
  if (offset < NOTHING) {
    return offset + STEP;
  }
  if (offset > WHOLE) {
    return offset - STEP;
  }
  return offset;
};

/** @hime5 effect-three.math.color.hue-sectors */
const HUE = { green: 2, blue: 4, turn: 6 } as const;

const hueToRgb = (low: number, high: number, offset: number): number => {
  const hue = wrapUnit(offset);
  if (hue < HSL_SIXTH) {
    return low + (high - low) * HUE.turn * hue;
  }
  if (hue < MIDPOINT) {
    return high;
  }
  if (hue < HSL_TWO_THIRDS) {
    return low + (high - low) * CUBE_FACES * (HSL_TWO_THIRDS - hue);
  }
  return low;
};

const hslHigh = (lit: number, sat: number): number => {
  if (lit <= MIDPOINT) {
    return lit * (STEP + sat);
  }
  return lit + sat - lit * sat;
};

export const colorFromHsl = (hue: number, saturation: number, lightness: number): Color => {
  const normHue = euclideanModulo(hue, WHOLE);
  const sat = clamp(saturation, NOTHING, WHOLE);
  const lit = clamp(lightness, NOTHING, WHOLE);
  if (sat === NOTHING) {
    return { red: lit, green: lit, blue: lit };
  }
  const high = hslHigh(lit, sat);
  const low = TWICE * lit - high;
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
  if (lightness <= MIDPOINT) {
    return delta / (bounds.maxVal + bounds.minVal);
  }
  return delta / (TWICE - bounds.maxVal - bounds.minVal);
};

const hslHue = (value: Color, maxVal: number, delta: number): number => {
  if (maxVal === value.red) {
    let wrap = 0;
    if (value.green < value.blue) {
      wrap = HUE.turn;
    }
    return (value.green - value.blue) / delta + wrap;
  }
  if (maxVal === value.green) {
    return (value.blue - value.red) / delta + HUE.green;
  }
  return (value.red - value.green) / delta + HUE.blue;
};

export const colorToHsl = (
  value: Color,
): Readonly<{ hue: number; saturation: number; lightness: number }> => {
  const maxVal = Math.max(value.red, value.green, value.blue);
  const minVal = Math.min(value.red, value.green, value.blue);
  const lightness = (minVal + maxVal) * MIDPOINT;
  if (minVal === maxVal) {
    return { hue: 0, saturation: 0, lightness };
  }
  const delta = maxVal - minVal;
  return {
    hue: hslHue(value, maxVal, delta) / CUBE_FACES,
    saturation: hslSaturation(delta, { maxVal, minVal }, lightness),
    lightness,
  };
};

export const colorLerp = (first: Color, second: Color, alpha: number): Color => ({
  red: first.red + (second.red - first.red) * alpha,
  green: first.green + (second.green - first.green) * alpha,
  blue: first.blue + (second.blue - first.blue) * alpha,
});
