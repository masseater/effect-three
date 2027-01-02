import { BYTE_MAX, NOTHING } from "@effect-three/numbers";

import { srgbToLinear } from "#/math/color.ts";
import type { Color } from "#/math/color.ts";
import { clamp } from "#/math/utils.ts";

/** @hime5 effect-three.math.kelvin.range */
const KELVIN = { min: 1000, max: 40_000, unit: 100, white: 66, dark: 19, hot: 60, warm: 10 };

/** @hime5 effect-three.math.kelvin.red-fit */
const RED_FIT = { gain: 329.698727446, power: -0.1332047592 };

/** @hime5 effect-three.math.kelvin.green-fit */
const GREEN_FIT = {
  slope: 99.4708025861,
  base: 161.1195681661,
  gain: 288.1221695283,
  power: -0.0755148492,
};

/** @hime5 effect-three.math.kelvin.blue-fit */
const BLUE_FIT = { slope: 138.5177312231, base: 305.0447927307 };

const redByte = (heat: number): number => {
  if (heat <= KELVIN.white) {
    return BYTE_MAX;
  }
  return RED_FIT.gain * (heat - KELVIN.hot) ** RED_FIT.power;
};

const greenByte = (heat: number): number => {
  if (heat <= KELVIN.white) {
    return GREEN_FIT.slope * Math.log(heat) - GREEN_FIT.base;
  }
  return GREEN_FIT.gain * (heat - KELVIN.hot) ** GREEN_FIT.power;
};

const blueByte = (heat: number): number => {
  if (heat >= KELVIN.white) {
    return BYTE_MAX;
  }
  if (heat <= KELVIN.dark) {
    return NOTHING;
  }
  return BLUE_FIT.slope * Math.log(heat - KELVIN.warm) - BLUE_FIT.base;
};

const toLinear = (byte: number): number => srgbToLinear(clamp(byte, NOTHING, BYTE_MAX) / BYTE_MAX);

export const colorFromKelvin = (kelvin: number): Color => {
  const heat = clamp(kelvin, KELVIN.min, KELVIN.max) / KELVIN.unit;
  return {
    red: toLinear(redByte(heat)),
    green: toLinear(greenByte(heat)),
    blue: toLinear(blueByte(heat)),
  };
};
