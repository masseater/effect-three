import { createColor, vec3 } from "@effect-three/math/math";
import { MIDPOINT, NOTHING, STEP, VEC3_SIZE, WHOLE } from "@effect-three/numbers";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";
import { array, constantFrom, integer, record } from "fast-check";
import { Color, Vector3 } from "three";
import type { AnimationClip } from "three";
import { AnimationClipCreator } from "three/addons/animation/AnimationClipCreator.js";

import {
  materialColorClip,
  pulsationClip,
  rotationClip,
  scaleAxisClip,
  shakeClip,
  visibilityClip,
} from "./index.ts";

/** @hime5 effect-three.test.ready-clips.plan */
const PLAN = { tolerance: 1e-5, runs: 200, grain: 8 } as const;

/** @hime5 effect-three.test.ready-clips.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.ready-clips.seeds */
const FIXED_SEEDS = [FIRST_SEED];

const isClose = (own: readonly number[], upstream: readonly number[]): boolean =>
  own.length === upstream.length &&
  pipe(
    upstream,
    EffArray.every((value, index) => {
      const mine = own[index] ?? Number.NaN;
      return Object.is(mine, value) || Math.abs(mine - value) <= PLAN.tolerance;
    }),
  );

/** @hime5 effect-three.test.ready-clips.size */
const sizeHistory = integer({ min: 1, max: 24 }).map((step) => step / PLAN.grain);

/** @hime5 effect-three.test.ready-clips.case */
const caseArb = record({
  duration: sizeHistory,
  reach: sizeHistory,
  axis: constantFrom("x", "y", "z"),
  colors: array(constantFrom("#ff0000", "#3366cc", "#ffffff"), { minLength: 1, maxLength: 5 }),
});

type Case = Parameters<Parameters<typeof caseArb.map>[0]>[0];

type Clip = ReturnType<typeof rotationClip>;

const valueRows = (values: Iterable<unknown>): readonly number[] =>
  pipe(EffArray.fromIterable(values), EffArray.map(Number));

const rowsOf = ({ duration, tracks }: Clip): readonly number[] => [
  duration,
  ...EffArray.flatMap(({ times, values }: Clip["tracks"][number]) => [
    ...times,
    ...valueRows(values),
  ])(tracks),
];

const sameClip = (own: Clip, upstream: Readonly<AnimationClip>): boolean => {
  const { duration, tracks } = upstream;
  const rows = [duration];
  for (const { times, values } of tracks) {
    rows.push(...times, ...valueRows(values));
  }
  const names = EffArray.map(({ name }: Readonly<{ name: string }>) => name);
  return (
    EffArray.join(names(own.tracks), " ") === EffArray.join(names(tracks), " ") &&
    isClose(rowsOf(own), rows)
  );
};

const everyRow = ({ tracks }: Readonly<AnimationClip>, stride: number): readonly number[] => {
  const rows: number[] = [];
  for (const { values } of tracks) {
    rows.push(...valueRows(values));
  }
  return pipe(
    rows,
    EffArray.filter((_value, order) => order % stride === NOTHING),
  );
};

const replay = (rolls: readonly number[]): (() => number) => {
  let next = 0;
  return () => {
    const roll = rolls[next] ?? NOTHING;
    next += STEP;
    return roll;
  };
};

const sameShake = ({ duration, reach }: Case): boolean => {
  const scale = new Vector3(reach, reach, reach);
  const upstream = AnimationClipCreator.CreateShakeAnimation(duration, scale);
  const rolls = EffArray.map((value: number) => (value / reach + WHOLE) * MIDPOINT)(
    everyRow(upstream, STEP),
  );
  return sameClip(shakeClip(duration, vec3(reach, reach, reach), replay(rolls)), upstream);
};

const samePulse = ({ duration, reach }: Case): boolean => {
  const upstream = AnimationClipCreator.CreatePulsationAnimation(duration, reach);
  const rolls = EffArray.map((value: number) => value / reach)(everyRow(upstream, VEC3_SIZE));
  return sameClip(pulsationClip(duration, reach, replay(rolls)), upstream);
};

const isListed = (value: unknown): value is number[] => EffArray.isArray(value);

const sameColors = ({ colors, duration }: Case): boolean => {
  const own = EffArray.map((name: string) => createColor(name).toImmutable())(colors);
  const tints: unknown = EffArray.map((name: string) => new Color(name))(colors);
  return (
    isListed(tints) &&
    sameClip(
      materialColorClip(duration, own),
      AnimationClipCreator.CreateMaterialColorAnimation(duration, tints),
    )
  );
};

const compare = (plan: Case): Readonly<Record<string, boolean>> => {
  const { axis, duration } = plan;
  return {
    color: sameColors(plan),
    pulse: samePulse(plan),
    scale: sameClip(
      scaleAxisClip(duration, axis),
      AnimationClipCreator.CreateScaleAxisAnimation(duration, axis),
    ),
    shake: sameShake(plan),
    turn: sameClip(
      rotationClip(duration, axis),
      AnimationClipCreator.CreateRotationAnimation(duration, axis),
    ),
    visible: sameClip(
      visibilityClip(duration),
      AnimationClipCreator.CreateVisibilityAnimation(duration),
    ),
  };
};

oracleProperty({
  id: "effect-three.runtime.ready-clips-like-three",
  owns: [
    "src/animation/ready-clips/ready-clips.ts#materialColorClip",
    "src/animation/ready-clips/ready-clips.ts#pulsationClip",
    "src/animation/ready-clips/ready-clips.ts#rotationClip",
    "src/animation/ready-clips/ready-clips.ts#scaleAxisClip",
    "src/animation/ready-clips/ready-clips.ts#shakeClip",
    "src/animation/ready-clips/ready-clips.ts#visibilityClip",
  ],
  law: {
    statement: "Ready-made clips have the track names, times and values of three.",
    authority: "three@0.188.0 AnimationClipCreator",
    limits: "Random values are replayed from three.",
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
        Option.fromUndefinedOr(differs(checkpoint, "tracks", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
