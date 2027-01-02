import { vec3 } from "@effect-three/math/math";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { double, record } from "fast-check";

import type { AudioDistanceModel } from "./contract.ts";
import {
  computeAudioFrequencySummary,
  createAudioListener,
  createAudioSource,
  createPositionalAudio,
  evaluatePositionalGain,
} from "./index.ts";

/** @hime5 effect-three.test.audio.nothing */
const NOTHING = 0;

/** @hime5 effect-three.test.audio.sample-table */
const SAMPLE = { n1: 1, n2: 2 } as const;

/** @hime5 effect-three.test.audio.step */
const STEP = 1;

/** @hime5 effect-three.test.audio.twice */
const TWICE = 2;

/** @hime5 effect-three.test.audio.whole */
const WHOLE = 1;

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
const FIXED_SEEDS: readonly [number] = [WHOLE];

/** @hime5 effect-three.test.audio.plan-arb */
const audioPlanArb = record({
  nearDist: double({ min: 1, max: MAX_DIST, noNaN: true }),
  farDelta: double({ min: 0, max: MAX_DIST, noNaN: true }),
  rolloff: double({ min: 0, max: 2, noNaN: true }),
});

const checkModelMonotonic = (model: AudioDistanceModel, plan: AudioPlan): boolean => {
  const src = createAudioSource("s1", { gain: 1 });
  const audio = createPositionalAudio(src, vec3(), {
    distanceModel: model,
    refDistance: 1,
    maxDistance: MAX_DIST * TWICE,
    rolloffFactor: plan.rolloff,
    orientation: vec3(NOTHING, NOTHING, WHOLE),
    coneInnerAngle: 90,
    coneOuterAngle: 180,
    coneOuterGain: OUTER_GAIN,
  });
  const nearGain = evaluatePositionalGain(
    audio,
    createAudioListener(vec3(NOTHING, NOTHING, plan.nearDist), {
      forward: vec3(NOTHING, NOTHING, -WHOLE),
      up: vec3(NOTHING, WHOLE, NOTHING),
    }),
  );
  const farGain = evaluatePositionalGain(
    audio,
    createAudioListener(vec3(NOTHING, NOTHING, plan.nearDist + plan.farDelta), {
      forward: vec3(NOTHING, NOTHING, -WHOLE),
      up: vec3(NOTHING, WHOLE, NOTHING),
    }),
  );
  const backGain = evaluatePositionalGain(
    audio,
    createAudioListener(vec3(NOTHING, NOTHING, -plan.nearDist), {
      forward: vec3(NOTHING, NOTHING, WHOLE),
      up: vec3(NOTHING, WHOLE, NOTHING),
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
    const summary = computeAudioFrequencySummary(
      new Uint8Array([SAMPLE.n1, SAMPLE.n2, SAMPLE.n2 + WHOLE]),
    );
    const defAudio = createPositionalAudio(createAudioSource("d", { gain: 1 }), vec3(), {
      coneInnerAngle: 30,
      coneOuterAngle: 60,
      coneOuterGain: OUTER_GAIN,
    });
    const coincidentGain = evaluatePositionalGain(
      defAudio,
      createAudioListener(vec3(), {
        forward: vec3(NOTHING, NOTHING, -WHOLE),
        up: vec3(NOTHING, WHOLE, NOTHING),
      }),
    );
    observe(
      "allOk",
      checkModelMonotonic("linear", plan) &&
        checkModelMonotonic("inverse", plan) &&
        checkModelMonotonic("exponential", plan) &&
        defAudio.orientation.zz === WHOLE &&
        Math.abs(coincidentGain - STEP) <= TOL &&
        summary.peak === SAMPLE.n2 + WHOLE,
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
