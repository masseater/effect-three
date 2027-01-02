import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Predicate, Record as EffRecord, pipe } from "effect";
import { constantFrom, double, integer, record } from "fast-check";
import { Color as ThreeColor } from "three";
import type { HSL } from "three";
import { ColorConverter } from "three/addons/math/ColorConverter.js";
import { Lut } from "three/addons/math/Lut.js";
import { setKelvin } from "three/addons/utils/ColorUtils.js";

import { colorFromHsv, colorFromKelvin, colorMapStops, colorToHsv, createLut } from "./index.ts";

/** @hime5 effect-three.test.palettes-parity.plan */
const PLAN = { tolerance: 1e-9, runs: 200, samples: 20, radix: 16, spread: 3 } as const;

/** @hime5 effect-three.test.palettes-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.palettes-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.palettes-parity.names */
const PALETTE_NAMES = {
  rainbow: true,
  cooltowarm: true,
  blackbody: true,
  grayscale: true,
} satisfies Record<Parameters<typeof colorMapStops>[0], boolean>;

/** @hime5 effect-three.test.palettes-parity.unit */
const unitArb = double({ min: -0.2, max: 1.2, noNaN: true });

/** @hime5 effect-three.test.palettes-parity.case */
const caseArb = record({
  palette: constantFrom(...EffRecord.keys(PALETTE_NAMES)),
  count: integer({ min: 2, max: 64 }),
  hue: double({ min: -2, max: 2, noNaN: true }),
  saturation: unitArb,
  brightness: unitArb,
  kelvin: double({ min: 500, max: 45_000, noNaN: true }),
  low: double({ min: -3, max: 0, noNaN: true }),
  high: double({ min: 1, max: 3, noNaN: true }),
});

/** @hime5 effect-three.test.palettes-parity.plan-shape */
interface PaletteCase {
  readonly palette: Parameters<typeof colorMapStops>[0];
  readonly count: number;
  readonly hue: number;
  readonly saturation: number;
  readonly brightness: number;
  readonly kelvin: number;
  readonly low: number;
  readonly high: number;
}

const isClose = (own: readonly number[], upstream: readonly number[]): boolean =>
  own.length === upstream.length &&
  pipe(
    upstream,
    EffArray.every((value, index) => {
      const mine = own[index] ?? Number.NaN;
      return Object.is(mine, value) || Math.abs(mine - value) <= PLAN.tolerance;
    }),
  );
const channels = ({ blue, green, red }: ReturnType<typeof colorFromKelvin>): readonly number[] => [
  red,
  green,
  blue,
];

const compareLut = ({
  count,
  high,
  low,
  palette,
}: PaletteCase): Readonly<Record<string, boolean>> => {
  const own = createLut(colorMapStops(palette), count).withRange(low, high);
  const upstream = new Lut(palette, count).setMin(low).setMax(high);
  const values = EffArray.makeBy(PLAN.samples, (step) => low + (step * high) / PLAN.spread);
  return {
    colors: isClose(
      EffArray.flatMap(channels)(own.colors),
      EffArray.flatMap((color: ThreeColor) => color.toArray())(upstream.lut),
    ),
    picks: isClose(
      EffArray.flatMap((value: number) => channels(own.getColor(value)))(values),
      EffArray.flatMap((value: number) => upstream.getColor(value).toArray())(values),
    ),
    stops: isClose(
      EffArray.flatMap(({ at, hex }: ReturnType<typeof colorMapStops>[number]) => [
        at,
        Number.parseInt(hex, PLAN.radix),
      ])(colorMapStops(palette)),
      EffArray.flatMap((stop: object) => EffArray.map(Number)(EffRecord.values({ ...stop })))(
        upstream.map,
      ),
    ),
  };
};

const isCanvas = (value: unknown): value is HTMLCanvasElement => Predicate.isObject(value);

const comparePixels = ({ count, palette }: PaletteCase): boolean => {
  const own = createLut(colorMapStops(palette), count).toPixels();
  const pixels = { data: new Uint8ClampedArray(own.length) };
  const context = {
    getImageData: (): typeof pixels => pixels,
    putImageData: (): typeof pixels => pixels,
  };
  for (const canvas of EffArray.filter(isCanvas)([{ getContext: () => context }])) {
    new Lut(palette, count).updateCanvas(canvas);
  }
  return isClose([...own], [...pixels.data]);
};

const isHsl = (value: unknown): value is HSL => Predicate.isObject(value);

const upstreamHsv = (color: ThreeColor): readonly number[] =>
  pipe(
    [{}],
    EffArray.filter(isHsl),
    EffArray.flatMap((target) => EffRecord.values({ ...ColorConverter.getHSV(color, target) })),
  );

const compare = (plan: PaletteCase): Readonly<Record<string, boolean>> => {
  const { brightness, hue, kelvin, saturation } = plan;
  const own = colorFromHsv(hue, saturation, brightness);
  const upstream = ColorConverter.setHSV(new ThreeColor(), hue, saturation, brightness);
  const parted = colorToHsv(own);
  return {
    ...compareLut(plan),
    pixels: comparePixels(plan),
    hsv: isClose(channels(own), upstream.toArray()),
    parted: isClose([parted.hue, parted.saturation, parted.brightness], upstreamHsv(upstream)),
    kelvin: isClose(
      channels(colorFromKelvin(kelvin)),
      setKelvin(new ThreeColor(), kelvin).toArray(),
    ),
  };
};

oracleProperty({
  id: "effect-three.math.palettes-match-three",
  owns: [
    "src/math/palettes/hsv.ts#colorFromHsv",
    "src/math/palettes/hsv.ts#colorToHsv",
    "src/math/palettes/kelvin.ts#colorFromKelvin",
    "src/math/palettes/lut.ts#createLut",
  ],
  law: {
    statement: "Lookup tables, HSV colors and color temperatures give the colors of three@0.188.0.",
    authority:
      "three@0.188.0 examples/jsm/math Lut.js and ColorConverter.js, examples/jsm/utils/ColorUtils.js",
    limits: "Tables of 2 to 64 colors; temperatures from 500 K to 45,000 K.",
  },
  histories: { arbitrary: caseArb, runs: PLAN.runs, fixedSeeds: FIXED_SEEDS },
  model: () => true,
  driver: (plan, observe) => {
    for (const [name, isSame] of EffRecord.toEntries(compare(plan))) {
      observe(name, isSame);
    }
  },
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three palette", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
