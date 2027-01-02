import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";
import { array, double, integer, record, tuple } from "fast-check";
import {
  SH_BAND_COMPONENTS,
  SH_BAND_WORDS,
  createGaussianSplatGeometry,
  createPackedSphericalHarmonicsBand,
  getSphericalHarmonicsDegree,
  linearToSH0,
  sh0ToLinear,
  sigmoid as upstreamSigmoid,
  writeColorBytesFromSH0,
  writeCovariance,
} from "three/addons/utils/GaussianSplatUtils.js";

import {
  colorFromHarmonics,
  createPackedHarmonics,
  harmonicsBand,
  harmonicsFromColor,
  sigmoid,
  splatColorBytes,
  splatCovariance,
  splatGeometry,
  splatHarmonicsDegree,
} from "#/geometry/index.ts";

/** @hime5 effect-three.test.splats-parity.plan */
const PLAN = {
  tolerance: 1e-5,
  runs: 80,
  axes: 3,
  channels: 4,
  covariance: 6,
  start: 0,
  second: 2,
} as const;

/** @hime5 effect-three.test.splats-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.splats-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.splats-parity.share */
const shareArb = double({ min: -2, max: 2, noNaN: true });

/** @hime5 effect-three.test.splats-parity.case */
const caseArb = record({
  centers: array(tuple(shareArb, shareArb, shareArb), { minLength: 1, maxLength: 8 }),
  scale: tuple(shareArb, shareArb, shareArb),
  turn: tuple(shareArb, shareArb, shareArb, double({ min: 0.1, max: 2, noNaN: true })),
  degree: integer({ min: 1, max: 3 }),
});

/** @hime5 effect-three.test.splats-parity.plan-shape */
interface SplatCase {
  readonly centers: readonly (readonly number[])[];
  readonly scale: readonly [number, number, number];
  readonly turn: readonly [number, number, number, number];
  readonly degree: number;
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

const compareValues = ({ scale, turn }: SplatCase): Readonly<Record<string, boolean>> => {
  const [width, height, depth] = scale;
  const [x, y, zz, ww] = turn;
  const covariance = new Float32Array(PLAN.covariance);
  writeCovariance(covariance, PLAN.start, ...scale, ...turn);
  const bytes = new Uint8ClampedArray(PLAN.channels);
  writeColorBytesFromSH0(bytes, PLAN.start, ...turn);
  const own = splatCovariance({ x: width, y: height, zz: depth }, { x, y, zz, ww });
  const tint = splatColorBytes({ red: x, green: y, blue: zz, alpha: ww });
  return {
    covariance: isClose(own, [...covariance]),
    bytes: isClose([...Uint8ClampedArray.from(tint)], [...bytes]),
    sigmoid: isClose([sigmoid(x)], [upstreamSigmoid(x)]),
    toColor: isClose([colorFromHarmonics(x)], [sh0ToLinear(x)]),
    toHarmonics: isClose([harmonicsFromColor(x)], [linearToSH0(x)]),
  };
};

/** @hime5 effect-three.test.splats-parity.degrees */
const DEGREE = { low: 1, middle: 2, high: 3 } as const;

const DEGREES = Object.freeze([DEGREE.low, DEGREE.middle, DEGREE.high]);

const compareBands = ({ centers }: SplatCase): Readonly<Record<string, boolean>> => ({
  bands: pipe(
    DEGREES,
    EffArray.every((degree) => {
      const { components, words } = harmonicsBand(degree);
      const { packed } = createPackedHarmonics(centers.length, degree);
      return (
        components === SH_BAND_COMPONENTS[degree] &&
        words === SH_BAND_WORDS[degree] &&
        isClose([...packed], [...createPackedSphericalHarmonicsBand(centers.length, degree).packed])
      );
    }),
  ),
});

const harmonicsOf = (
  count: number,
  degree: number,
): Readonly<{ first: Uint32Array; second?: Uint32Array; third?: Uint32Array }> => {
  const { high, low, middle } = DEGREE;
  const first = createPackedHarmonics(count, low).packed;
  const second = createPackedHarmonics(count, middle).packed;
  if (degree === low) {
    return { first };
  }
  if (degree === middle) {
    return { first, second };
  }
  return { first, second, third: createPackedHarmonics(count, high).packed };
};

const compareClouds = ({ centers, degree }: SplatCase): Readonly<Record<string, boolean>> => {
  const places = Float32Array.from(centers.flat());
  const colors = new Uint8Array(centers.length * PLAN.channels);
  const covariances = new Float32Array(centers.length * PLAN.covariance);
  const harmonics = harmonicsOf(centers.length, degree);
  const upstream = createGaussianSplatGeometry(places, covariances, colors, {
    sh1: harmonics.first,
    sh2: harmonics.second,
    sh3: harmonics.third,
  });
  const own = splatGeometry({ centers: places, colors, covariances, harmonics });
  const sphere = Option.fromNullOr(upstream.boundingSphere);
  return {
    names: Option.exists(
      own,
      ({ attributes }) =>
        EffRecord.keys(attributes).length === EffRecord.keys(upstream.attributes).length,
    ),
    degree: own.pipe(
      Option.flatMap(splatHarmonicsDegree),
      Option.exists((held) => held === getSphericalHarmonicsDegree(upstream)),
    ),
    radius: own.pipe(
      Option.flatMap(({ boundingSphere }) => boundingSphere),
      Option.exists(({ radius }) =>
        Option.exists(sphere, (theirs) => isClose([radius], [theirs.radius])),
      ),
    ),
    gap: Option.isNone(
      splatGeometry({
        centers: places,
        colors,
        covariances,
        harmonics: { second: createPackedHarmonics(centers.length, PLAN.second).packed },
      }),
    ),
  };
};

const compare = (plan: SplatCase): Readonly<Record<string, boolean>> => ({
  ...compareValues(plan),
  ...compareBands(plan),
  ...compareClouds(plan),
});

oracleProperty({
  id: "effect-three.geometry.splats-match-three",
  owns: [
    "src/geometry/splats/harmonics.ts#createPackedHarmonics",
    "src/geometry/splats/harmonics.ts#splatHarmonicsDegree",
    "src/geometry/splats/splats.ts#splatColorBytes",
    "src/geometry/splats/splats.ts#splatCovariance",
    "src/geometry/splats/splats.ts#splatGeometry",
  ],
  law: {
    statement:
      "Splat covariances, colors, spherical harmonics bands and clouds hold the values of three@0.188.0.",
    authority: "three@0.188.0 examples/jsm/utils/GaussianSplatUtils.js",
    limits: "Up to 8 splats with up to 3 bands of harmonics.",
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
        Option.fromUndefinedOr(differs(checkpoint, "three splats", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
