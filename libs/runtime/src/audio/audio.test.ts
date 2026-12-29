import { vec3 } from "@effect-three/math/math";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { double, record } from "fast-check";

import type { AudioDistanceModel } from "#/types.ts";

import {
  computeAudioFrequencySummary,
  createAudioListener,
  createAudioSource,
  createPositionalAudio,
  evaluatePositionalGain,
} from "./index.ts";

/** @hime5 effect-three.test.audio.zero */
const ZERO = 0;

/** @hime5 effect-three.test.audio.one */
const ONE = 1;

/** @hime5 effect-three.test.audio.two */
const TWO = 2;

/** @hime5 effect-three.test.audio.runs */
const RUNS = 100;

/** @hime5 effect-three.test.audio.tol */
const TOL = 1e-5;

/** @hime5 effect-three.test.audio.max-dist */
const MAX_DIST = 50;

/** @hime5 effect-three.test.audio.outer-gain */
const OUTER_GAIN = 0.2;

/** @hime5 effect-three.test.audio.authority */
const AUTHORITY =
  "PositionalAudio gain follows WebAudio linear, inverse, and exponential distance models monotonically and applies directional cone attenuation.";

/** @hime5 effect-three.test.audio.plan */
interface AudioPlan {
  readonly nearDist: number;
  readonly farDelta: number;
  readonly rolloff: number;
}

/** @hime5 effect-three.test.audio.fixed-seeds */
const FIXED_SEEDS: readonly [number] = [ONE];

/** @hime5 effect-three.test.audio.plan-arb */
const audioPlanArb = record({
  nearDist: double({ min: ONE, max: MAX_DIST, noNaN: true }),
  farDelta: double({ min: ZERO, max: MAX_DIST, noNaN: true }),
  rolloff: double({ min: ZERO, max: TWO, noNaN: true }),
});

const checkModelMonotonic = (model: AudioDistanceModel, plan: AudioPlan): boolean => {
  const src = createAudioSource("s1", { gain: ONE });
  const audio = createPositionalAudio(src, vec3(), {
    distanceModel: model,
    refDistance: ONE,
    maxDistance: MAX_DIST * TWO,
    rolloffFactor: plan.rolloff,
    orientation: vec3(ZERO, ZERO, ONE),
    coneInnerAngle: 90,
    coneOuterAngle: 180,
    coneOuterGain: OUTER_GAIN,
  });
  const nearGain = evaluatePositionalGain(
    audio,
    createAudioListener(vec3(ZERO, ZERO, plan.nearDist), {
      forward: vec3(ZERO, ZERO, -ONE),
      up: vec3(ZERO, ONE, ZERO),
    }),
  );
  const farGain = evaluatePositionalGain(
    audio,
    createAudioListener(vec3(ZERO, ZERO, plan.nearDist + plan.farDelta), {
      forward: vec3(ZERO, ZERO, -ONE),
      up: vec3(ZERO, ONE, ZERO),
    }),
  );
  const backGain = evaluatePositionalGain(
    audio,
    createAudioListener(vec3(ZERO, ZERO, -plan.nearDist), {
      forward: vec3(ZERO, ZERO, ONE),
      up: vec3(ZERO, ONE, ZERO),
    }),
  );
  return nearGain >= farGain - TOL && backGain <= nearGain * OUTER_GAIN + TOL;
};

const readObs = (observations: readonly Observation[], key: string): unknown => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      return item.value;
    }
  }
  return false;
};

oracleProperty({
  id: "effect-three.audio.distance-and-cone-models",
  owns: ["src/audio/audio.ts#evaluatePositionalGain"],
  law: {
    statement:
      "Linear, inverse, and exponential distance models decrease monotonically with distance and attenuate outside the directional cone.",
    authority: AUTHORITY,
    limits: "nearDist in [1, 50], farDelta in [0, 50], rolloff in [0, 2].",
  },
  histories: {
    arbitrary: audioPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ allOk: true }),
  driver: (plan, observe) => {
    const summary = computeAudioFrequencySummary(new Uint8Array([ONE, TWO, TWO + ONE]));
    const defAudio = createPositionalAudio(createAudioSource("d", { gain: ONE }), vec3(), {
      coneInnerAngle: 30,
      coneOuterAngle: 60,
      coneOuterGain: OUTER_GAIN,
    });
    const coincidentGain = evaluatePositionalGain(
      defAudio,
      createAudioListener(vec3(), { forward: vec3(ZERO, ZERO, -ONE), up: vec3(ZERO, ONE, ZERO) }),
    );
    observe(
      "allOk",
      checkModelMonotonic("linear", plan) &&
        checkModelMonotonic("inverse", plan) &&
        checkModelMonotonic("exponential", plan) &&
        defAudio.orientation.zz === ONE &&
        Math.abs(coincidentGain - ONE) <= TOL &&
        summary.peak === TWO + ONE,
    );
  },
  check: (_plan, observations, expected) => {
    const val = readObs(observations, "allOk");
    if (!Predicate.isBoolean(val) || val !== expected.allOk) {
      return Option.fromUndefinedOr(differs("allOk", "allOk", val, expected.allOk)).pipe(
        Option.getOrElse(() => pass),
      );
    }
    return pass;
  },
});
