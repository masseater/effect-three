import { MIDPOINT, NOTHING, STEP, TWICE, WHOLE } from "@effect-three/numbers";
import { Number as EffNumber } from "effect";

import { dataTexture, decodeHalfWords, fromHalfFloat } from "#/textures/index.ts";

/** @hime5 effect-three.materials.dfg-lut.lut-size */
const LUT_SIZE = 16;

/** @hime5 effect-three.materials.dfg-lut.rg16f-base64 */
const DFG_RG16F_BASE64 =
  "tTDROkwxTTrSMxw57zUoOPM3pjbRODk1eTkQNPg5UjJTOvAwlDrJL786NS7aOgUt6DofLO064CrqOtEp4Tr/KDg25DhKNs44mTZeOE43LDc5OKQ13DhiNG45xDLeOTQxKzoDMFk6Oi5tOuEsbjq6K186MypJOgopLTomKAo66CaUONc2lzjJNqM4dTa8OKw17jicND45MjOXOYYx4jk4MBM6dS4pOvUsLTqsKyE6/ykEOrwo3DmQJ605GiZ4OfokrDmoNKw5ozSuOYA0rjkjNLE5DjPCOakx4DljMPw5tS4MOh0tFDrPKwc6/ynpOaMovjk8J4k5syVKOYgkBzlFI3c6IzJ2Oh8yczoEMmo6szFYOhQxRTo7MDQ6ti4mOjEtHjrvKws6DSrsOaEowDkbJ4c5gCVEOUkk+ji9Iqw4VSEHO8ovBjvKLwA7uC/0Onwv2zrqLrQ6AC6FOuwsXjrFKzY6ACoNOpko3DkHJ6A5YiVaOSQkCzloIrc4/SBfONEfaTu5LGg7uyxiO7ssVjuuLDs7eCwNOwoszzrjKpI6mClUOmcoFzrQJtM5PCWJOQIkNTkmItw4vSB9OFQfHTizHak7aymoO28pozt7KZg7hyl/O3YpTjsnKQ47lSjCOrcnczo7JiM65yTQOZsjdjnZIRc5fiCyOOceSzhTHcc3HhzSO8sl0TvTJc078CXCOx8mrTtFJn07LSY+O8Ql7DoPJZM6OiQyOs4i0DlbIWk5KiD+OG4ejzjxHB84mxtiN90Z6TurIek7tyHlO+Uh3TtBIsk7pyKgO+wiYjvNIg87RyKuOnUhRDqIINQ5SR9gOb4d6Th3HHA46BrxN1MZCDcbGPY76hz2O/sc8zs4Hew7vR3aO3wetzslH307eR8sO0wfxjqmHlU6ux3aOb0cWjmdG9g4ABpVOKwYqzc8F7c2mBX8OzYX/DtZF/k75xf0O5YY5DuXGcY7qBqRO4QbQzvSG946ihtlOs0a4jnTGVc5zRjKOLMXPjgTFm03vxRvNl4T/zsbEP87ORD8O8gQ+TsmEuo7KBTPO4QVnzvFFlQ7mhfwOs4XdjpxF+o5pBZWOacVvzinFCk4eRM1N+oRLTahEAA8GwYAPGoG/jscCPo7TArtOxYN1TuzD6k7TRFjO3wSATsvE4U6RBP0OdISVzkNErU4IhEXODwQAzfTDvA1bQ0APHoAADyJAP47HQH7O3wC8Dv6BNo7gQixO80KbzuXDBA7ew2TOvEN/jnvDVk5ig2vOOkMCDgxDNU28Aq5NaMJADwAAAA8AQD/OxUA+ztZAPI7/QDdO98BtzscA3k7fAQdO9QFoDrVBgg6WgddOV4Hqjj3BvQ3SAasNnYFhjWfBA==";

/** @hime5 effect-three.materials.dfg-lut.words */
const DFG_WORDS = decodeHalfWords(DFG_RG16F_BASE64);

/** @hime5 effect-three.materials.dfg-lut.texture */
const DFG_LUT_TEXTURE = dataTexture({
  id: "effect-three-dfg-lut",
  width: LUT_SIZE,
  height: LUT_SIZE,
  format: "rg16float",
  minFilter: "linear",
  magFilter: "linear",
  data: DFG_WORDS,
});

const readTexel = (col: number, row: number, channel: number): number =>
  fromHalfFloat(DFG_WORDS[(row * LUT_SIZE + col) * TWICE + channel] ?? NOTHING);

const texelAxis = (coord: number): Readonly<{ low: number; high: number; frac: number }> => {
  const pos = coord * LUT_SIZE - MIDPOINT;
  const base = Math.floor(pos);
  const bounds = { minimum: 0, maximum: LUT_SIZE - STEP };
  return {
    low: EffNumber.clamp(base, bounds),
    high: EffNumber.clamp(base + STEP, bounds),
    frac: pos - base,
  };
};

const mixNumber = (first: number, second: number, weight: number): number =>
  first + (second - first) * weight;

export const sampleDfgLut = (
  nDotV: number,
  roughness: number,
): Readonly<{ scale: number; bias: number }> => {
  const unit = { minimum: 0, maximum: 1 };
  const col = texelAxis(EffNumber.clamp(roughness, unit));
  const row = texelAxis(EffNumber.clamp(nDotV, unit));
  const channel = (idx: number): number =>
    mixNumber(
      mixNumber(readTexel(col.low, row.low, idx), readTexel(col.high, row.low, idx), col.frac),
      mixNumber(readTexel(col.low, row.high, idx), readTexel(col.high, row.high, idx), col.frac),
      row.frac,
    );
  return { scale: channel(NOTHING), bias: channel(WHOLE) };
};

export const dfgLutTexture = (): ReturnType<typeof dataTexture> => DFG_LUT_TEXTURE;
