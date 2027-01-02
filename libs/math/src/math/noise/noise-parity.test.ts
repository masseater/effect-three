import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";
import { array, double, integer, record } from "fast-check";
import {
  halton as threeHalton,
  haltonSequence as threeHaltonSequence,
} from "three/addons/math/Halton.js";
import { ImprovedNoise } from "three/addons/math/ImprovedNoise.js";
import { SimplexNoise } from "three/addons/math/SimplexNoise.js";

import { createSeededRandom } from "#/math/random.ts";

import { createSimplexNoise, halton, haltonSequence, improvedNoise } from "./index.ts";

/** @hime5 effect-three.test.noise-parity.plan */
const PLAN = { tolerance: 1e-10, runs: 200, spread: 300, grid: 2 } as const;

/** @hime5 effect-three.test.noise-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.noise-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.noise-parity.coordinate */
const coordinateArb = double({ min: -PLAN.spread, max: PLAN.spread, noNaN: true });

/** @hime5 effect-three.test.noise-parity.case */
const caseArb = record({
  seed: integer(),
  index: integer({ min: 0, max: 5000 }),
  base: integer({ min: 2, max: 11 }),
  length: integer({ min: 0, max: 8 }),
  places: array(
    record({ x: coordinateArb, y: coordinateArb, zz: coordinateArb, ww: coordinateArb }),
    { minLength: 4, maxLength: 4 },
  ),
});

/** @hime5 effect-three.test.noise-parity.place */
interface Place {
  readonly x: number;
  readonly y: number;
  readonly zz: number;
  readonly ww: number;
}

/** @hime5 effect-three.test.noise-parity.plan-shape */
interface NoiseCase {
  readonly seed: number;
  readonly index: number;
  readonly base: number;
  readonly length: number;
  readonly places: readonly Place[];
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
const snapped = ({ ww, x, y, zz }: Place): Place => ({
  x: Math.round(x) / PLAN.grid,
  y: Math.round(y) / PLAN.grid,
  zz: Math.round(zz) / PLAN.grid,
  ww: Math.round(ww) / PLAN.grid,
});

const compareSimplex = ({ places, seed }: NoiseCase): Readonly<Record<string, boolean>> => {
  const own = createSimplexNoise(createSeededRandom(seed));
  const upstream = new SimplexNoise({ random: createSeededRandom(seed) });
  const spots = [...places, ...EffArray.map(snapped)(places)];
  return {
    plane: isClose(
      EffArray.map(({ x, y }: Place) => own.noise(x, y))(spots),
      EffArray.map(({ x, y }: Place) => upstream.noise(x, y))(spots),
    ),
    space: isClose(
      EffArray.map(({ x, y, zz }: Place) => own.noise3d(x, y, zz))(spots),
      EffArray.map(({ x, y, zz }: Place) => upstream.noise3d(x, y, zz))(spots),
    ),
    time: isClose(
      EffArray.map(({ ww, x, y, zz }: Place) => own.noise4d(x, y, zz, ww))(spots),
      EffArray.map(({ ww, x, y, zz }: Place) => upstream.noise4d(x, y, zz, ww))(spots),
    ),
  };
};

const compare = (plan: NoiseCase): Readonly<Record<string, boolean>> => {
  const upstream = new ImprovedNoise();
  const { base, index, length, places } = plan;
  return {
    ...compareSimplex(plan),
    improved: isClose(
      EffArray.map(({ x, y, zz }: Place) => improvedNoise(x, y, zz))(places),
      EffArray.map(({ x, y, zz }: Place) => upstream.noise(x, y, zz))(places),
    ),
    halton: isClose([halton(index, base)], [threeHalton(index, base)]),
    sequence: isClose(
      haltonSequence(base, base + FIRST_SEED, length).flat(),
      threeHaltonSequence(base, base + FIRST_SEED, length).flat(),
    ),
  };
};

oracleProperty({
  id: "effect-three.math.noise-matches-three",
  owns: [
    "src/math/noise/halton.ts#haltonSequence",
    "src/math/noise/improved-noise.ts#improvedNoise",
    "src/math/noise/simplex-noise.ts#createSimplexNoise",
  ],
  law: {
    statement:
      "Halton points, Perlin noise and simplex noise give the values of three@0.188.0 for the same random source.",
    authority: "three@0.188.0 examples/jsm/math Halton.js, ImprovedNoise.js and SimplexNoise.js",
    limits:
      "Coordinates from -300 to 300, including points on the half grid where simplex corners tie.",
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
        Option.fromUndefinedOr(differs(checkpoint, "three noise", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
