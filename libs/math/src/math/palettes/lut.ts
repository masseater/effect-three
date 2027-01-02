import {
  BYTE_MAX,
  HEX_RADIX,
  LAST_OFFSET,
  NOTHING,
  PAIR_SIZE,
  STEP,
  VEC4_SIZE,
  WHOLE,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Array as EffArray, Option, String as EffString, pipe } from "effect";

import { color, colorLerp } from "#/math/color.ts";
import type { Color } from "#/math/color.ts";
import { clamp } from "#/math/utils.ts";

/** @hime5 effect-three.math.lut.palette */
export type LutPalette = "rainbow" | "cooltowarm" | "blackbody" | "grayscale";

/** @hime5 effect-three.math.lut.stop */
export interface LutStop {
  readonly at: number;
  readonly hex: string;
}

/** @hime5 effect-three.math.lut.palettes */
const PALETTES: Readonly<Record<LutPalette, readonly LutStop[]>> = {
  rainbow: [
    { at: 0, hex: "0000ff" },
    { at: 0.2, hex: "00ffff" },
    { at: 0.5, hex: "00ff00" },
    { at: 0.8, hex: "ffff00" },
    { at: 1, hex: "ff0000" },
  ],
  cooltowarm: [
    { at: 0, hex: "3c4ec2" },
    { at: 0.2, hex: "9bbcff" },
    { at: 0.5, hex: "dcdcdc" },
    { at: 0.8, hex: "f6a385" },
    { at: 1, hex: "b40426" },
  ],
  blackbody: [
    { at: 0, hex: "000000" },
    { at: 0.2, hex: "780000" },
    { at: 0.5, hex: "e63200" },
    { at: 0.8, hex: "ffff00" },
    { at: 1, hex: "ffffff" },
  ],
  grayscale: [
    { at: 0, hex: "000000" },
    { at: 0.2, hex: "404040" },
    { at: 0.5, hex: "7f7f80" },
    { at: 0.8, hex: "bfbfbf" },
    { at: 1, hex: "ffffff" },
  ],
};

/** @hime5 effect-three.math.lut.default-count */
const DEFAULT_COUNT = 32;

/** @hime5 effect-three.math.lut.range */
interface LutRange {
  readonly min: number;
  readonly max: number;
}

/** @hime5 effect-three.math.lut.full-range */
const FULL_RANGE: LutRange = { min: 0, max: 1 };

/** @hime5 effect-three.math.lut.lut */
export interface Lut {
  readonly stops: readonly LutStop[];
  readonly colors: readonly Color[];
  readonly range: LutRange;
  readonly getColor: (value: number) => Color;
  readonly withRange: (min: number, max: number) => Lut;
  readonly toPixels: () => Uint8ClampedArray<ArrayBuffer>;
}

const channelAt = (hex: string, channel: number): number =>
  Number.parseInt(
    EffString.slice(channel * PAIR_SIZE, (channel + STEP) * PAIR_SIZE)(hex),
    HEX_RADIX,
  ) / BYTE_MAX;

const stopColor = ({ hex }: LutStop): Color => ({
  red: channelAt(hex, X_OFFSET),
  green: channelAt(hex, Y_OFFSET),
  blue: channelAt(hex, Z_OFFSET),
});

const blendStops = (
  stops: readonly LutStop[],
  isWithin: (lower: LutStop, upper: LutStop) => boolean,
  at: number,
): Option.Option<Color> =>
  pipe(
    EffArray.zip(stops, stops.slice(STEP)),
    EffArray.findFirst(([lower, upper]) => isWithin(lower, upper)),
    Option.map(([lower, upper]) =>
      colorLerp(stopColor(lower), stopColor(upper), (at - lower.at) / (upper.at - lower.at)),
    ),
  );

const tabulate = (stops: readonly LutStop[], count: number): readonly Color[] => {
  const colors = pipe(stops, EffArray.take(WHOLE), EffArray.map(stopColor));
  for (let index = 1; index < count; index += STEP) {
    const at = index * (WHOLE / count);
    const blend = blendStops(stops, (lower, upper) => at > lower.at && at <= upper.at, at);
    colors.push(...Option.toArray(blend));
  }
  return [...colors, ...pipe(stops, EffArray.takeRight(WHOLE), EffArray.map(stopColor))];
};

const paintPixels = (stops: readonly LutStop[], count: number): Uint8ClampedArray<ArrayBuffer> => {
  const pixels = new Uint8ClampedArray(count * VEC4_SIZE);
  for (let row = 0; row < count; row += STEP) {
    const at = (count - LAST_OFFSET - row) * (WHOLE / count);
    const blend = blendStops(stops, (lower, upper) => at < upper.at && at >= lower.at, at);
    for (const { blue, green, red } of Option.toArray(blend)) {
      const bytes = EffArray.map((channel: number) => Math.round(channel * BYTE_MAX))([
        red,
        green,
        blue,
        WHOLE,
      ]);
      pixels.set(bytes, row * VEC4_SIZE);
    }
  }
  return pixels;
};

export const colorMapStops = (palette: LutPalette): readonly LutStop[] => PALETTES[palette];

export const createLut = (
  stops: readonly LutStop[] = PALETTES.rainbow,
  count = DEFAULT_COUNT,
  range: LutRange = FULL_RANGE,
): Lut => {
  const colors = tabulate(stops, count);
  return {
    stops,
    colors,
    range,
    getColor: (value): Color => {
      const share = (clamp(value, range.min, range.max) - range.min) / (range.max - range.min);
      return colors[Math.round(share * count)] ?? color(NOTHING, NOTHING, NOTHING);
    },
    withRange: (min, max) => createLut(stops, count, { min, max }),
    toPixels: () => paintPixels(stops, count),
  };
};
