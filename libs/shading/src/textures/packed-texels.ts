import {
  BYTE_MAX,
  EIGHT,
  ELEVEN,
  FIFTEEN,
  FIVE,
  FOUR,
  FOURTEEN,
  NINE,
  ONE,
  SIX,
  TWELVE,
  TWO,
  ZERO,
} from "@effect-three/numbers";

import type { PackedTextureFormat, TextureFormat } from "#/types.ts";

/** @hime5 effect-three.textures.packed-texels.rgba */
export type TexelRgba = readonly [number, number, number, number];

/** @hime5 effect-three.textures.packed-texels.fields */
const FIELDS = { blue: 22, sharedBlue: 18, exponent: 27, exponentBias: 24, fiveBits: 31 } as const;

const bitsAt = (word: number, start: number, size: number): number =>
  Math.floor(word / TWO ** start) % TWO ** size;

const smallFloat = (word: number, start: number, mantissaBits: number): number => {
  const mantissa = bitsAt(word, start, mantissaBits) / TWO ** mantissaBits;
  const exponent = bitsAt(word, start + mantissaBits, FIVE);
  if (exponent === ZERO) {
    return mantissa * TWO ** -FOURTEEN;
  }
  return (ONE + mantissa) * TWO ** (exponent - FIFTEEN);
};

/** @hime5 effect-three.textures.packed-texels.table */
const PACKED: Readonly<Record<PackedTextureFormat, (word: number) => TexelRgba>> = {
  a8unorm: (word) => [ZERO, ZERO, ZERO, word / BYTE_MAX],
  rgba4unorm: (word) => [
    bitsAt(word, TWELVE, FOUR) / FIFTEEN,
    bitsAt(word, EIGHT, FOUR) / FIFTEEN,
    bitsAt(word, FOUR, FOUR) / FIFTEEN,
    bitsAt(word, ZERO, FOUR) / FIFTEEN,
  ],
  rgb5a1unorm: (word) => [
    bitsAt(word, ELEVEN, FIVE) / FIELDS.fiveBits,
    bitsAt(word, SIX, FIVE) / FIELDS.fiveBits,
    bitsAt(word, ONE, FIVE) / FIELDS.fiveBits,
    bitsAt(word, ZERO, ONE),
  ],
  rgb9e5ufloat: (word) => {
    const scale = TWO ** (bitsAt(word, FIELDS.exponent, FIVE) - FIELDS.exponentBias);
    return [
      bitsAt(word, ZERO, NINE) * scale,
      bitsAt(word, NINE, NINE) * scale,
      bitsAt(word, FIELDS.sharedBlue, NINE) * scale,
      ONE,
    ];
  },
  rg11b10ufloat: (word) => [
    smallFloat(word, ZERO, SIX),
    smallFloat(word, ELEVEN, SIX),
    smallFloat(word, FIELDS.blue, FIVE),
    ONE,
  ],
};

export const isPackedFormat = (format: TextureFormat): format is PackedTextureFormat =>
  format in PACKED;

export const unpackTexel = (format: PackedTextureFormat, word: number): TexelRgba =>
  PACKED[format](word);
