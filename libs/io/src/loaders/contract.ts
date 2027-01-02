import type { vec2 } from "@effect-three/math/math";

export type Vec2 = ReturnType<typeof vec2>;

/** @hime5 effect-three.io.types.svg-segment */
export interface SvgContour {
  readonly points: readonly Vec2[];
  readonly closed: boolean;
}

/** @hime5 effect-three.io.types.typeface-font */
export interface TypefaceFontDescriptor {
  readonly familyName: string;
  readonly resolution: number;
  readonly ascender: number;
  readonly descender: number;
  readonly underlineThickness: number;
  readonly boundingBox: Readonly<{ xMin: number; xMax: number; yMin: number; yMax: number }>;
  readonly glyphs: Readonly<Record<string, TypefaceGlyph>>;
}

/** @hime5 effect-three.io.types.typeface-glyph */
export interface TypefaceGlyph {
  readonly ha: number;
  readonly outline: string;
}
