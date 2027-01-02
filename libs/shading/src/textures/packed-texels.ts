import { BYTE_MAX, HALF_FLOAT_BIAS, NOTHING, SQUARED, STEP, WHOLE } from "@effect-three/numbers";

import type { PackedTextureFormat, TextureFormat } from "#/types.ts";

/** @hime5 effect-three.textures.packed-texels.rgba */
export type TexelRgba = readonly [number, number, number, number];

/** @hime5 effect-three.textures.packed-texels.rgba4 */
const RGBA4 = { red: 12, green: 8, blue: 4, alpha: 0, width: 4, max: 15 } as const;

/** @hime5 effect-three.textures.packed-texels.rgb5a1 */
const RGB5A1 = { red: 11, green: 6, blue: 1, alpha: 0, width: 5, alphaWidth: 1, max: 31 } as const;

/** @hime5 effect-three.textures.packed-texels.shared-exponent */
const SHARED = {
  red: 0,
  green: 9,
  blue: 18,
  exponent: 27,
  width: 9,
  exponentWidth: 5,
  bias: 24,
} as const;

/** @hime5 effect-three.textures.packed-texels.small-float */
const SMALL = {
  red: 0,
  green: 11,
  blue: 22,
  wide: 6,
  narrow: 5,
  exponentWidth: 5,
  least: -14,
} as const;

const bitsAt = (word: number, start: number, size: number): number =>
  Math.floor(word / SQUARED ** start) % SQUARED ** size;

const smallFloat = (word: number, start: number, mantissaBits: number): number => {
  const mantissa = bitsAt(word, start, mantissaBits) / SQUARED ** mantissaBits;
  const exponent = bitsAt(word, start + mantissaBits, SMALL.exponentWidth);
  if (exponent === NOTHING) {
    return mantissa * SQUARED ** SMALL.least;
  }
  return (STEP + mantissa) * SQUARED ** (exponent - HALF_FLOAT_BIAS);
};

/** @hime5 effect-three.textures.packed-texels.table */
const PACKED: Readonly<Record<PackedTextureFormat, (word: number) => TexelRgba>> = {
  a8unorm: (word) => [NOTHING, NOTHING, NOTHING, word / BYTE_MAX],
  rgba4unorm: (word) => [
    bitsAt(word, RGBA4.red, RGBA4.width) / RGBA4.max,
    bitsAt(word, RGBA4.green, RGBA4.width) / RGBA4.max,
    bitsAt(word, RGBA4.blue, RGBA4.width) / RGBA4.max,
    bitsAt(word, RGBA4.alpha, RGBA4.width) / RGBA4.max,
  ],
  rgb5a1unorm: (word) => [
    bitsAt(word, RGB5A1.red, RGB5A1.width) / RGB5A1.max,
    bitsAt(word, RGB5A1.green, RGB5A1.width) / RGB5A1.max,
    bitsAt(word, RGB5A1.blue, RGB5A1.width) / RGB5A1.max,
    bitsAt(word, RGB5A1.alpha, RGB5A1.alphaWidth),
  ],
  rgb9e5ufloat: (word) => {
    const scale = SQUARED ** (bitsAt(word, SHARED.exponent, SHARED.exponentWidth) - SHARED.bias);
    return [
      bitsAt(word, SHARED.red, SHARED.width) * scale,
      bitsAt(word, SHARED.green, SHARED.width) * scale,
      bitsAt(word, SHARED.blue, SHARED.width) * scale,
      WHOLE,
    ];
  },
  rg11b10ufloat: (word) => [
    smallFloat(word, SMALL.red, SMALL.wide),
    smallFloat(word, SMALL.green, SMALL.wide),
    smallFloat(word, SMALL.blue, SMALL.narrow),
    WHOLE,
  ],
};

export const isPackedFormat = (format: TextureFormat): format is PackedTextureFormat =>
  format in PACKED;

export const unpackTexel = (format: PackedTextureFormat, word: number): TexelRgba =>
  PACKED[format](word);
