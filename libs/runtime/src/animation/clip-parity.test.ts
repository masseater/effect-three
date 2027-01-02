import { NOTHING, WHOLE } from "@effect-three/numbers";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Effect, Option, Predicate, Record as EffRecord, pipe } from "effect";
import { array, boolean, constantFrom, double, integer, record } from "fast-check";
import {
  AnimationClip,
  AnimationUtils,
  BooleanKeyframeTrack,
  ColorKeyframeTrack,
  InterpolateBezier,
  InterpolateDiscrete,
  InterpolateLinear,
  InterpolateSmooth,
  NumberKeyframeTrack,
  PropertyBinding,
  QuaternionKeyframeTrack,
  StringKeyframeTrack,
  VectorKeyframeTrack,
} from "three";

import {
  animationClip,
  booleanKeyframeTrack,
  clipFromMorphSequence,
  clipToJson,
  clipsFromMorphSequences,
  colorKeyframeTrack,
  keyframeOrder,
  makeClipAdditive,
  numberKeyframeTrack,
  optimizeClip,
  parseClipJson,
  parseTrackPath,
  quaternionKeyframeTrack,
  sanitizeNodeName,
  scaleTrack,
  shiftTrack,
  sortKeyframes,
  stringKeyframeTrack,
  subclip,
  trimClip,
  validateClip,
  vectorKeyframeTrack,
} from "./index.ts";

/** @hime5 effect-three.test.clip-parity.sample-table */
const SAMPLE = { n3: 3 } as const;

/** @hime5 effect-three.test.clip-parity.plan */
const CLIP_PLAN = {
  tolerance: 1e-5,
  runs: 300,
  keys: 6,
  size: 4,
  fps: 30,
  frames: 120,
  lastStart: 60,
  reach: 2,
  names: 5,
} as const;

/** @hime5 effect-three.test.clip-parity.modes */
const MODES = {
  discrete: InterpolateDiscrete,
  linear: InterpolateLinear,
  smooth: InterpolateSmooth,
  bezier: InterpolateBezier,
} as const;

/** @hime5 effect-three.test.clip-parity.steps */
const STEPS = { none: 0, tiny: 0.1, quarter: 0.25, half: 0.5 } as const;

/** @hime5 effect-three.test.clip-parity.levels */
const LEVELS = { low: -2, half: -0.5, zero: 0, small: 0.25, same: 0.25, high: 2 } as const;

/** @hime5 effect-three.test.clip-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.clip-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.clip-parity.track-names */
const TRACK_NAMES = [
  ".position",
  "arm.position[x]",
  "arm.material.color",
  "arm.material[2].color[r]",
  "scene:arm.bones[wrist].scale",
  "a/b/arm.left.morphTargetInfluences[smile.wide]",
  "arm.map.offset[x]",
  "arm.material.map.offset",
  "position",
  "arm[2].position",
  "",
  ".",
  "arm.position[]",
] as const;

/** @hime5 effect-three.test.clip-parity.morph-names */
const MORPH_NAMES = ["walk1", "walk2", "walk3", "run01", "run02", "idle", "a-b_9"] as const;

/** @hime5 effect-three.test.clip-parity.key-plan */
interface KeyPlan {
  readonly steps: readonly number[];
  readonly values: readonly number[];
  readonly interpolation: keyof typeof MODES;
  readonly duration: number;
}

/** @hime5 effect-three.test.clip-parity.track-specs */
interface TrackSpecs {
  readonly times: number[];
  readonly vector: number[];
  readonly quaternion: number[];
  readonly number: number[];
  readonly flags: boolean[];
  readonly labels: string[];
  readonly inTangents: number[];
  readonly outTangents: number[];
}

const keyTimes = ({ steps }: KeyPlan): readonly number[] => {
  let now = -FIRST_SEED / CLIP_PLAN.size;
  return EffArray.map((step: number) => {
    now += step;
    return now;
  })(steps);
};

const trackSpecs = (plan: KeyPlan): TrackSpecs => {
  const times = [...keyTimes(plan)];
  const first = (count: number): number[] => plan.values.slice(NOTHING, times.length * count);
  const turns = EffArray.flatMap((key: number) => {
    const part = plan.values.slice(key * CLIP_PLAN.size, (key + FIRST_SEED) * CLIP_PLAN.size);
    return [...part.slice(FIRST_SEED), CLIP_PLAN.size];
  })([...times.keys()]);
  const single = first(WHOLE);
  return {
    times,
    vector: first(SAMPLE.n3),
    quaternion: turns,
    number: single,
    flags: EffArray.map((value: number) => value > NOTHING)(single),
    labels: EffArray.map((value: number) => String(Math.round(value)))(single),
    inTangents: [...single, ...single],
    outTangents: [...single, ...single],
  };
};

type OwnClip = ReturnType<typeof animationClip>;

type OwnTrack = Parameters<typeof shiftTrack>[0];

const ownClip = (plan: KeyPlan): OwnClip => {
  const { times, vector, quaternion, number, flags, labels, inTangents, outTangents } =
    trackSpecs(plan);
  const { interpolation, duration } = plan;
  return animationClip(
    "clip",
    [
      vectorKeyframeTrack(".position", times, { values: vector, interpolation }),
      quaternionKeyframeTrack(".quaternion", times, { values: quaternion, interpolation }),
      colorKeyframeTrack(".color", times, { values: vector, interpolation }),
      numberKeyframeTrack(".opacity", times, {
        values: number,
        interpolation,
        inTangents,
        outTangents,
      }),
      booleanKeyframeTrack(".visible", times, flags),
      stringKeyframeTrack(".name", times, labels),
    ],
    { duration, userData: { tag: "kept" } },
  );
};

const upstreamClip = (plan: KeyPlan): AnimationClip => {
  const { times, vector, quaternion, number, flags, labels, inTangents, outTangents } =
    trackSpecs(plan);
  const mode = MODES[plan.interpolation];
  const bent = Object.assign(new NumberKeyframeTrack(".opacity", times, number, mode), {
    settings: {
      inTangents: new Float32Array(inTangents),
      outTangents: new Float32Array(outTangents),
    },
  });
  const clip = new AnimationClip("clip", plan.duration, [
    new VectorKeyframeTrack(".position", times, vector, mode),
    new QuaternionKeyframeTrack(".quaternion", times, quaternion, mode),
    new ColorKeyframeTrack(".color", times, vector, mode),
    bent,
    new BooleanKeyframeTrack(".visible", times, flags),
    new StringKeyframeTrack(".name", times, labels),
  ]);
  clip.userData = { tag: "kept" };
  return clip;
};

const isSame = (own: unknown, upstream: unknown): boolean => {
  if (Predicate.isNumber(own) && Predicate.isNumber(upstream)) {
    return Object.is(own, upstream) || Math.abs(own - upstream) <= CLIP_PLAN.tolerance;
  }
  if (Predicate.isObjectKeyword(own) && Predicate.isObjectKeyword(upstream)) {
    const theirs = { ...upstream };
    return (
      EffRecord.size({ ...own }) === EffRecord.size(theirs) &&
      pipe(
        EffRecord.toEntries(theirs),
        EffArray.every(
          ([key, value]) => Predicate.hasProperty(own, key) && isSame(own[key], value),
        ),
      )
    );
  }
  return own === upstream;
};

/** @hime5 effect-three.test.clip-parity.unwritable */
const UNWRITABLE: unknown = "unwritable";

const ownJson = (clip: OwnClip): Effect.Effect<unknown> =>
  clipToJson(clip).pipe(
    Effect.match({
      onFailure: () => UNWRITABLE,
      onSuccess: (json): unknown => ({ ...json, uuid: "" }),
    }),
  );

const hasBrokenKeys = ({ tracks }: AnimationClip): boolean =>
  pipe(
    tracks,
    EffArray.flatMap(({ values }) => [...values]),
    EffArray.some(Number.isNaN),
  );

const upstreamJson = (clip: AnimationClip): unknown => {
  if (hasBrokenKeys(clip)) {
    return UNWRITABLE;
  }
  return { ...AnimationClip.toJSON(clip), uuid: "" };
};

/** @hime5 effect-three.test.clip-parity.edit-plan */
interface EditPlan extends KeyPlan {
  readonly startFrame: number;
  readonly endFrame: number;
  readonly noLoop: boolean;
  readonly morphs: readonly string[];
  readonly amount: number;
}

const moved = (plan: EditPlan): readonly [AnimationClip, AnimationClip, AnimationClip] => {
  const shifted = upstreamClip(plan);
  const scaled = upstreamClip(plan);
  const shiftedAndScaled = upstreamClip(plan);
  for (const [index, track] of shifted.tracks.entries()) {
    track.shift(plan.amount);
    EffArray.map((each: (typeof shifted)["tracks"][number]) => each.scale(plan.amount))(
      scaled.tracks.slice(index, index + FIRST_SEED),
    );
  }
  return [shifted, scaled, shiftedAndScaled];
};

const clipPairs = (plan: EditPlan): Readonly<Record<string, readonly [OwnClip, AnimationClip]>> => {
  const own = ownClip(plan);
  const { startFrame, endFrame, amount, noLoop } = plan;
  const range = { startFrame, endFrame, fps: CLIP_PLAN.fps };
  const [shifted, scaled, plain] = moved(plan);
  const morphs = EffArray.map((name: string) => ({ name, vertices: [] }))(plan.morphs);
  return {
    plain: [own, plain],
    shifted: [
      { ...own, tracks: EffArray.map((track: OwnTrack) => shiftTrack(track, amount))(own.tracks) },
      shifted,
    ],
    scaled: [
      { ...own, tracks: EffArray.map((track: OwnTrack) => scaleTrack(track, amount))(own.tracks) },
      scaled,
    ],
    trimmed: [trimClip(own), upstreamClip(plan).trim()],
    optimized: [optimizeClip(own), upstreamClip(plan).optimize()],
    subclip: [
      subclip(own, "part", range),
      AnimationUtils.subclip(upstreamClip(plan), "part", startFrame, endFrame, CLIP_PLAN.fps),
    ],
    additive: [
      makeClipAdditive(own, { referenceFrame: startFrame }),
      AnimationUtils.makeClipAdditive(upstreamClip(plan), startFrame),
    ],
    additiveToOther: [
      makeClipAdditive(own, { referenceFrame: startFrame, referenceClip: trimClip(own), fps: 0 }),
      AnimationUtils.makeClipAdditive(
        upstreamClip(plan),
        startFrame,
        upstreamClip(plan).trim(),
        NOTHING,
      ),
    ],
    morph: [
      clipFromMorphSequence("morph", plan.morphs, { fps: CLIP_PLAN.size, noLoop }),
      AnimationClip.CreateFromMorphTargetSequence("morph", morphs, CLIP_PLAN.size, noLoop),
    ],
  };
};

const morphGroupsSame = Effect.fn(function* morphGroupsSame({ morphs, noLoop }: EditPlan) {
  const named = EffArray.map((name: string) => ({ name, vertices: [] }))(morphs);
  const own = yield* Effect.forEach(
    clipsFromMorphSequences(morphs, { fps: CLIP_PLAN.size, noLoop }),
    ownJson,
    { concurrency: 1 },
  );
  const upstream = AnimationClip.CreateClipsFromMorphTargetSequences(named, CLIP_PLAN.size, noLoop);
  return isSame(own, EffArray.map(upstreamJson)(upstream));
});

const upstreamPath = (name: string): Effect.Effect<unknown> =>
  Effect.try({
    try: (): unknown => {
      const { nodeName, objectName, objectIndex, propertyName, propertyIndex } =
        PropertyBinding.parseTrackName(name);
      const parts = {
        node: nodeName,
        part: objectName,
        partIndex: objectIndex,
        property: propertyName,
        index: propertyIndex,
      };
      return pipe(
        parts,
        EffRecord.map((part: unknown) => part ?? ""),
      );
    },
    catch: () => "invalid" as const,
  }).pipe(Effect.match({ onFailure: (reason): unknown => reason, onSuccess: (path) => path }));

const pathChecks = Effect.fn(function* pathChecks({ trackName }: Readonly<{ trackName: string }>) {
  const own = Option.getOrElse(parseTrackPath(trackName), () => "invalid");
  const upstream = yield* upstreamPath(trackName);
  const spaced = `${trackName} x`;
  return {
    path: isSame(own, upstream),
    sanitized: sanitizeNodeName(spaced) === PropertyBinding.sanitizeNodeName(spaced),
  };
});

const orderChecks = ({ values }: KeyPlan): Readonly<Record<string, boolean>> => {
  const order = keyframeOrder(values);
  const sorted = AnimationUtils.sortedArray([...values], WHOLE, [...order]);
  return {
    order: isSame(order, AnimationUtils.getKeyframeOrder([...values])),
    sorted: isSame(sortKeyframes(values, WHOLE, order), sorted),
  };
};

const parsesSame = (upstream: AnimationClip): Effect.Effect<boolean> =>
  parseClipJson(AnimationClip.toJSON(upstream)).pipe(
    Effect.matchEffect({
      onFailure: () => Effect.succeed(UNWRITABLE),
      onSuccess: ownJson,
    }),
    Effect.map((json) => isSame(json, upstreamJson(upstream))),
  );

const clipChecks = Effect.fn(function* clipChecks(
  name: string,
  own: OwnClip,
  upstream: AnimationClip,
) {
  const json = yield* ownJson(own);
  const isParsedSame = yield* parsesSame(upstream);
  return {
    [name]: isSame(json, upstreamJson(upstream)),
    [`${name} is valid`]: validateClip(own) === upstream.validate(),
    [`${name} parsed`]: isParsedSame,
  };
});

const allChecks = Effect.fn(function* allChecks(plan: EditPlan & Readonly<{ trackName: string }>) {
  const clips = yield* Effect.forEach(
    EffRecord.toEntries(clipPairs(plan)),
    ([name, [own, upstream]]) => clipChecks(name, own, upstream),
    { concurrency: 1 },
  );
  const paths = yield* pathChecks(plan);
  const groups = { "morph groups": yield* morphGroupsSame(plan) };
  return EffArray.flatMap((checks: Readonly<Record<string, boolean>>) =>
    EffRecord.toEntries(checks),
  )([...clips, groups, paths, orderChecks(plan)]);
});

/** @hime5 effect-three.test.clip-parity.step */
const step = constantFrom(...EffRecord.values(STEPS));

/** @hime5 effect-three.test.clip-parity.key-value */
const keyValue = constantFrom(...EffRecord.values(LEVELS));

/** @hime5 effect-three.test.clip-parity.morph-name */
const morphName = constantFrom(...MORPH_NAMES);

oracleProperty({
  id: "effect-three.animation.clip-edits-match-three",
  owns: [
    "src/animation/clips.ts#makeClipAdditive",
    "src/animation/track-edits.ts#optimizeTrack",
    "src/animation/clip-json.ts#parseClipJson",
    "src/animation/track-path.ts#parseTrackPath",
  ],
  law: {
    statement: "Editing, serializing and parsing clips gives the same keys as three.",
    authority: "three@0.188.0 AnimationClip, KeyframeTrack, AnimationUtils and PropertyBinding",
    limits: "One to six keys, every track kind and every interpolation three exports.",
  },
  histories: {
    arbitrary: record({
      steps: array(step, { minLength: 1, maxLength: CLIP_PLAN.keys }),
      values: array(keyValue, {
        minLength: CLIP_PLAN.keys * CLIP_PLAN.size,
        maxLength: CLIP_PLAN.keys * CLIP_PLAN.size,
      }),
      interpolation: constantFrom("discrete", "linear", "smooth", "bezier"),
      duration: double({ min: -1, max: CLIP_PLAN.reach, noNaN: true }),
      startFrame: integer({ min: 0, max: CLIP_PLAN.lastStart }),
      endFrame: integer({ min: 0, max: CLIP_PLAN.frames }),
      noLoop: boolean(),
      morphs: array(morphName, { minLength: 1, maxLength: CLIP_PLAN.names }),
      amount: double({ min: 0.1, max: CLIP_PLAN.reach, noNaN: true }),
      trackName: constantFrom(...TRACK_NAMES),
    }),
    runs: CLIP_PLAN.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (plan, observe) =>
    Effect.runPromise(
      Effect.gen(function* observeChecks() {
        for (const [name, isMatching] of yield* allChecks(plan)) {
          observe(name, isMatching);
        }
      }),
    ),
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.findFirst(observations, ({ value }) => value !== expected).pipe(
      Option.flatMap(({ checkpoint, value }) =>
        Option.fromUndefinedOr(differs(checkpoint, "three clip", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
