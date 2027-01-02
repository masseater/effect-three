import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord } from "effect";
import { array, boolean, constantFrom, integer, record } from "fast-check";
import { TextGeometry } from "three/addons/geometries/TextGeometry.js";
import type { TextGeometryParameters } from "three/addons/geometries/TextGeometry.js";
import { Font } from "three/addons/loaders/FontLoader.js";

import type { BufferGeometry } from "#/types.ts";

import { createTextGeometry, parseTypefaceJson } from "./index.ts";

/** @hime5 effect-three.test.text.plan */
const TEXT_PLAN = {
  tolerance: 1e-3,
  runs: 100,
  letters: ["o", "l", "i", "z", "\n"],
  lines: ["ltr", "rtl"],
} as const;

/** @hime5 effect-three.test.text.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.text.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.text.keys */
const KEYS = { round: "o", bar: "l", dotted: "i", outline: "o" } as const;

/** @hime5 effect-three.test.text.typeface */
const TYPEFACE = {
  familyName: "Parity",
  resolution: 1000,
  ascender: 900,
  descender: -200,
  underlinePosition: -100,
  underlineThickness: 50,
  original_font_information: {},
  boundingBox: { xMin: 0, xMax: 800, yMin: -200, yMax: 900 },
  glyphs: {
    [KEYS.round]: {
      ha: 700,
      x_min: 0,
      x_max: 700,
      [KEYS.outline]:
        "m 300 0 q 0 300 0 0 q 300 600 0 600 q 600 300 600 600 q 300 0 600 0 m 300 150 q 450 300 450 150 q 300 450 450 450 q 150 300 150 450 q 300 150 150 150",
    },
    [KEYS.bar]: {
      ha: 300,
      x_min: 0,
      x_max: 300,
      [KEYS.outline]: "m 50 0 l 50 800 l 150 800 l 150 0 l 50 0",
    },
    [KEYS.dotted]: {
      ha: 280,
      x_min: 0,
      x_max: 280,
      [KEYS.outline]:
        "m 40 0 l 40 500 l 140 500 l 140 0 l 40 0 m 40 600 b 140 600 40 700 140 700 l 40 600",
    },
    "?": { ha: 400, x_min: 0, x_max: 400, [KEYS.outline]: "m 0 0 l 0 300 l 300 300 l 0 0" },
  },
};

const isClose = (own: ArrayLike<number>, upstream: Iterable<number> & ArrayLike<number>): boolean =>
  own.length === upstream.length &&
  EffArray.every(
    [...upstream],
    (value, index) => Math.abs((own[index] ?? Number.NaN) - value) <= TEXT_PLAN.tolerance,
  );

const isSameGeometry = (own: BufferGeometry, upstream: Readonly<TextGeometry>): boolean =>
  EffArray.every(["position", "normal", "uv"], (name) => {
    const expected = upstream.getAttribute(name).array;
    return Option.exists(EffRecord.get(own.attributes, name), ({ array: values }) =>
      isClose(values, expected),
    );
  });

const directionOf = (
  line: (typeof TEXT_PLAN.lines)[number],
  isVertical: boolean,
): NonNullable<TextGeometryParameters["direction"]> => {
  if (isVertical) {
    return "tb";
  }
  return line;
};

/** @hime5 effect-three.test.text.letter */
const letterArb = constantFrom(...TEXT_PLAN.letters);

oracleProperty({
  id: "effect-three.loaders.text-matches-three",
  owns: ["src/loaders/text.ts#createTextGeometry", "src/loaders/text.ts#parseTypefaceJson"],
  law: {
    statement:
      "Text has the vertices of the three@0.188.0 TextGeometry, with holes, line breaks, missing letters and every writing direction.",
    authority: "three@0.188.0 TextGeometry and FontLoader",
    limits: "Up to 5 letters of a hand-written typeface.",
  },
  histories: {
    arbitrary: record({
      letters: array(letterArb, { minLength: 1, maxLength: 5 }),
      line: constantFrom(...TEXT_PLAN.lines),
      isVertical: boolean(),
      size: integer({ min: 1, max: 120 }),
      bevelEnabled: boolean(),
    }),
    runs: TEXT_PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: ({ letters, line, isVertical, size, bevelEnabled }, observe) => {
    const text = EffArray.join("")(letters);
    const direction = directionOf(line, isVertical);
    const options = { size, direction, bevelEnabled, bevelSize: 1, bevelThickness: 1 };
    const upstream: TextGeometryParameters = { ...options, font: new Font(TYPEFACE) };
    const font = parseTypefaceJson(TYPEFACE);
    const own = createTextGeometry(font, text, options);
    const expected = new TextGeometry(text, upstream);
    observe("isSame", isSameGeometry(own, expected));
  },
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.head(observations).pipe(
      Option.flatMap(({ value }) =>
        Option.fromUndefinedOr(differs("isSame", "three text", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
