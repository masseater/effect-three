import { MIDPOINT, NOTHING, TWICE, WHOLE } from "@effect-three/numbers";

import { colorFromHsl, colorToHsl } from "#/math/color.ts";
import type { Color } from "#/math/color.ts";
import { clamp } from "#/math/utils.ts";

/** @hime5 effect-three.math.hsv.hsv */
export interface Hsv {
  readonly hue: number;
  readonly saturation: number;
  readonly brightness: number;
}

const litSaturation = (span: number, doubled: number): number => {
  if (doubled === NOTHING || doubled === TWICE) {
    return NOTHING;
  }
  return span / Math.min(doubled, TWICE - doubled);
};

const keptSaturation = (span: number, brightness: number): number => {
  if (brightness === NOTHING) {
    return NOTHING;
  }
  return (TWICE * span) / brightness;
};

export const colorFromHsv = (hue: number, saturation: number, brightness: number): Color => {
  const sat = clamp(saturation, NOTHING, WHOLE);
  const bright = clamp(brightness, NOTHING, WHOLE);
  const doubled = (TWICE - sat) * bright;
  return colorFromHsl(hue, litSaturation(sat * bright, doubled), doubled * MIDPOINT);
};

export const colorToHsv = (value: Color): Hsv => {
  const { hue, lightness, saturation } = colorToHsl(value);
  const span = saturation * Math.min(lightness, WHOLE - lightness);
  const brightness = lightness + span;
  return { hue, saturation: keptSaturation(span, brightness), brightness };
};
