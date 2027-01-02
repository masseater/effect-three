import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";
import { array, constantFrom, double, record } from "fast-check";
import {
  BezierInterpolant,
  CubicInterpolant,
  DiscreteInterpolant,
  LinearInterpolant,
  QuaternionLinearInterpolant,
  WrapAroundEnding,
  ZeroCurvatureEnding,
  ZeroSlopeEnding,
} from "three";

import {
  sampleBezier,
  sampleCubic,
  sampleDiscrete,
  sampleLinear,
  sampleQuaternionLinear,
} from "./index.ts";

/** @hime5 effect-three.test.interpolant-parity.plan */
const SAMPLE_PLAN = {
  tolerance: 1e-9,
  runs: 300,
  stride: 4,
  keys: 5,
  reach: 3,
  lean: 0.2,
  one: 1,
  zero: 0,
} as const;

/** @hime5 effect-three.test.interpolant-parity.endings */
const ENDINGS = {
  "zero-curvature": ZeroCurvatureEnding,
  "zero-slope": ZeroSlopeEnding,
  "wrap-around": WrapAroundEnding,
} as const;

/** @hime5 effect-three.test.interpolant-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.interpolant-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.interpolant-parity.curve */
interface CurvePlan {
  readonly steps: readonly number[];
  readonly values: readonly number[];
  readonly start: keyof typeof ENDINGS;
  readonly end: keyof typeof ENDINGS;
}

const keyTimes = (steps: readonly number[]): readonly number[] => {
  let now = -SAMPLE_PLAN.one;
  return EffArray.map((step: number) => {
    now += step;
    return now;
  })(steps);
};

const leanTangents = (
  times: readonly number[],
  values: readonly number[],
  lean: number,
): readonly number[] =>
  EffArray.flatMap((value: number, index) => [
    (times[Math.floor(index / SAMPLE_PLAN.stride)] ?? SAMPLE_PLAN.zero) + lean,
    value - lean,
  ])(values);

const isClose = (own: readonly number[], upstream: ArrayLike<number>): boolean =>
  own.length === upstream.length &&
  pipe(
    own,
    EffArray.every(
      (value, index) =>
        Math.abs(value - (upstream[index] ?? Number.NaN)) <=
        SAMPLE_PLAN.tolerance * Math.max(Math.abs(value), SAMPLE_PLAN.one),
    ),
  );

/** @hime5 effect-three.test.interpolant-parity.sampled-track */
interface SampledTrack {
  readonly times: readonly number[];
  readonly values: readonly number[];
  readonly stride: number;
}

/** @hime5 effect-three.test.interpolant-parity.sample-pair */
interface SamplePair {
  readonly own: (time: number) => readonly number[];
  readonly upstream: Readonly<{ evaluate: (time: number) => ArrayLike<number> }>;
}

const upstreamSource = ({
  times,
  values,
  stride,
}: SampledTrack): readonly [Float64Array, Float64Array, number, Float64Array] => [
  new Float64Array(times),
  new Float64Array(values),
  stride,
  new Float64Array(stride),
];

const straightPairs = (track: SampledTrack): Readonly<Record<string, SamplePair>> => {
  const source = upstreamSource(track);
  return {
    discrete: {
      own: (time) => sampleDiscrete(track, time),
      upstream: new DiscreteInterpolant(...source),
    },
    linear: {
      own: (time) => sampleLinear(track, time),
      upstream: new LinearInterpolant(...source),
    },
    quaternion: {
      own: (time) => sampleQuaternionLinear(track, time),
      upstream: new QuaternionLinearInterpolant(...source),
    },
    straightBezier: {
      own: (time) => sampleBezier(track, time),
      upstream: new BezierInterpolant(...source),
    },
  };
};

const curvedPairs = (
  track: SampledTrack,
  { start, end }: CurvePlan,
): Readonly<Record<string, SamplePair>> => {
  const source = upstreamSource(track);
  const { times, values } = track;
  const inTangents = leanTangents(times, values, -SAMPLE_PLAN.lean);
  const outTangents = leanTangents(times, values, SAMPLE_PLAN.lean);
  const settings = { endingStart: ENDINGS[start], endingEnd: ENDINGS[end] };
  return {
    cubic: {
      own: (time) => sampleCubic({ ...track, endingStart: start, endingEnd: end }, time),
      upstream: Object.assign(new CubicInterpolant(...source), { settings }),
    },
    bezier: {
      own: (time) => sampleBezier({ ...track, inTangents, outTangents }, time),
      upstream: Object.assign(new BezierInterpolant(...source), { inTangents, outTangents }),
    },
  };
};

const samplePairs = (plan: CurvePlan): Readonly<Record<string, SamplePair>> => {
  const times = keyTimes(plan.steps);
  const { stride } = SAMPLE_PLAN;
  const track = {
    times,
    values: plan.values.slice(SAMPLE_PLAN.zero, times.length * stride),
    stride,
  };
  return { ...straightPairs(track), ...curvedPairs(track, plan) };
};

/** @hime5 effect-three.test.interpolant-parity.ending */
const ending = constantFrom("zero-curvature", "zero-slope", "wrap-around");

/** @hime5 effect-three.test.interpolant-parity.coordinate */
const coordinate = double({ min: -SAMPLE_PLAN.reach, max: SAMPLE_PLAN.reach, noNaN: true });

/** @hime5 effect-three.test.interpolant-parity.key-step */
const keyStep = double({ min: 0.01, max: 1, noNaN: true });

oracleProperty({
  id: "effect-three.math.interpolants-match-three",
  owns: ["src/math/interpolants.ts#sampleInterpolated"],
  law: {
    statement: "Every interpolant returns the same sample as three at any time.",
    authority: "three@0.188.0 Interpolant and its subclasses",
    limits: "Two to five keys of four channels, including times outside the keys.",
  },
  histories: {
    arbitrary: record({
      steps: array(keyStep, { minLength: 2, maxLength: SAMPLE_PLAN.keys }),
      values: array(coordinate, {
        minLength: SAMPLE_PLAN.keys * SAMPLE_PLAN.stride,
        maxLength: SAMPLE_PLAN.keys * SAMPLE_PLAN.stride,
      }),
      start: ending,
      end: ending,
      queries: array(coordinate, { minLength: 1, maxLength: SAMPLE_PLAN.keys }),
    }),
    runs: SAMPLE_PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (plan, observe) => {
    const times = [...plan.queries, ...keyTimes(plan.steps)];
    for (const [name, { own, upstream }] of EffRecord.toEntries(samplePairs(plan))) {
      for (const time of times) {
        observe(`${name} at ${time}`, isClose(own(time), upstream.evaluate(time)));
      }
    }
  },
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three sample", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
