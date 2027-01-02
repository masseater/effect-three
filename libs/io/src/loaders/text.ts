import { createShapePath } from "@effect-three/math/curves";
import type { createShape } from "@effect-three/math/curves";
import { vec2, vec2Add, vec2Scale } from "@effect-three/math/math";
import { NOTHING, STEP, TWICE, VEC2_SIZE } from "@effect-three/numbers";
import { extrudeGeometry } from "@effect-three/spatial/geometry";
import { Array as EffArray, Option, Record as EffRecord, String as Str, pipe } from "effect";

import type { BufferGeometry } from "#/types.ts";

import type { TypefaceFontDescriptor, Vec2 } from "./contract.ts";

/** @hime5 effect-three.io.text.defaults */
const TEXT = { size: 100, depth: 50, bevelThickness: 10, bevelSize: 8 } as const;

/** @hime5 effect-three.io.text.outline-key */
const OUTLINE_KEY = "o";

/** @hime5 effect-three.io.text.fallback-glyph */
const FALLBACK_GLYPH = "?";

/** @hime5 effect-three.io.text.direction */
type TextDirection = "ltr" | "rtl" | "tb";

/** @hime5 effect-three.io.text.layout */
interface TextLayout {
  readonly size?: number;
  readonly direction?: TextDirection;
}

interface TextOptions extends TextLayout, NonNullable<Parameters<typeof extrudeGeometry>[1]> {}

/** @hime5 effect-three.io.text.strokes-by-size */
const STROKES_BY_SIZE = ["ml", "q", "b"] as const;

const readGlyphOutline = (entry: Readonly<Record<string, string | number>>): string => {
  const raw = entry[OUTLINE_KEY];
  if (typeof raw === "string") {
    return raw;
  }
  return "";
};

export const parseTypefaceJson = (
  font: Readonly<
    Omit<TypefaceFontDescriptor, "glyphs"> & {
      glyphs: Readonly<
        Record<string, Readonly<{ ha: number } & Readonly<Record<string, string | number>>>>
      >;
    }
  >,
): TypefaceFontDescriptor => ({
  familyName: font.familyName,
  resolution: font.resolution,
  ascender: font.ascender,
  descender: font.descender,
  underlineThickness: font.underlineThickness,
  boundingBox: font.boundingBox,
  glyphs: pipe(
    font.glyphs,
    EffRecord.map((entry) => ({ ha: entry.ha, outline: readGlyphOutline(entry) })),
  ),
});

const drawStroke = (
  path: ReturnType<typeof createShapePath>,
  action: string,
  points: readonly Vec2[],
): void => {
  const [end = vec2(), first = vec2(), second = vec2()] = points;
  if (action === "m") {
    path.moveTo(end);
  }
  if (action === "l") {
    path.lineTo(end);
  }
  if (action === "q") {
    path.quadraticCurveTo(first, end);
  }
  if (action === "b") {
    path.bezierCurveTo(first, second, end);
  }
};

/** @hime5 effect-three.io.text.stroke */
interface GlyphStroke {
  readonly action: string;
  readonly points: readonly Vec2[];
}

const strokeSize = (action: string): number =>
  EffArray.findFirstIndex(STROKES_BY_SIZE, (letters) => Str.includes(action)(letters)).pipe(
    Option.match({ onNone: () => NOTHING, onSome: (index) => index + STEP }),
  );

const readPoints = (tokens: readonly string[]): readonly Vec2[] =>
  EffArray.map(([x, y = "0"]: EffArray.NonEmptyReadonlyArray<string>) =>
    vec2(Number(x), Number(y)),
  )(EffArray.chunksOf(tokens, VEC2_SIZE));

const listStrokes = (outline: string): readonly GlyphStroke[] => {
  const tokens = Str.split(" ")(outline);
  const strokes: GlyphStroke[] = [];
  let cursor = 0;
  while (cursor < tokens.length) {
    const action = tokens[cursor] ?? "";
    const end = cursor + STEP + strokeSize(action) * TWICE;
    strokes.push({ action, points: readPoints(tokens.slice(cursor + STEP, end)) });
    cursor = end;
  }
  return strokes;
};

const drawGlyph = (
  outline: string,
  scale: number,
  origin: Vec2,
): ReturnType<typeof createShapePath> => {
  const path = createShapePath();
  const place = EffArray.map((point: Vec2) => vec2Add(vec2Scale(point, scale), origin));
  for (const { action, points } of listStrokes(outline)) {
    drawStroke(path, action, place(points));
  }
  return path;
};

const orderLetters = (text: string, direction: TextDirection): readonly string[] => {
  const letters = EffArray.fromIterable(text);
  if (direction === "ltr") {
    return letters;
  }
  return EffArray.reverse(letters);
};

const glyphOf = (
  font: TypefaceFontDescriptor,
  letter: string,
): TypefaceFontDescriptor["glyphs"][string] =>
  EffRecord.get(font.glyphs, letter).pipe(
    Option.orElse(() => EffRecord.get(font.glyphs, FALLBACK_GLYPH)),
    Option.getOrElse(() => ({ ha: 0, outline: "" })),
  );

const advanceOf = (
  font: TypefaceFontDescriptor,
  letter: string,
  direction: TextDirection,
): Vec2 => {
  if (direction === "tb") {
    return vec2(NOTHING, font.ascender);
  }
  return vec2(glyphOf(font, letter).ha, NOTHING);
};

const lineHeightOf = ({ boundingBox, underlineThickness }: TypefaceFontDescriptor): number =>
  boundingBox.yMax - boundingBox.yMin + underlineThickness;

export const textShapes = (
  font: TypefaceFontDescriptor,
  text: string,
  { direction = "ltr", size = TEXT.size }: TextLayout = {},
): readonly ReturnType<typeof createShape>[] => {
  const scale = size / font.resolution;
  const shapes: ReturnType<typeof createShape>[] = [];
  let origin = vec2();
  for (const letter of orderLetters(text, direction)) {
    if (letter === "\n") {
      origin = vec2(NOTHING, origin.y - lineHeightOf(font) * scale);
    } else {
      shapes.push(...drawGlyph(glyphOf(font, letter).outline, scale, origin).toShapes());
      origin = vec2Add(origin, vec2Scale(advanceOf(font, letter, direction), scale));
    }
  }
  return shapes;
};

export const createTextGeometry = (
  font: TypefaceFontDescriptor,
  text: string,
  options: TextOptions = {},
): BufferGeometry =>
  extrudeGeometry(textShapes(font, text, options), {
    depth: TEXT.depth,
    bevelThickness: TEXT.bevelThickness,
    bevelSize: TEXT.bevelSize,
    bevelEnabled: false,
    ...options,
  });
