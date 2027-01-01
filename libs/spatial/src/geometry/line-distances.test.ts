import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord } from "effect";
import { array, double, record, tuple } from "fast-check";
import {
  Float32BufferAttribute,
  Line,
  LineSegments,
  Sprite,
  BufferGeometry as UpstreamGeometry,
} from "three";

import type { BufferGeometry } from "#/types.ts";

import { bufferAttribute, bufferGeometry, computeLineDistances, spriteGeometry } from "./index.ts";

/** @hime5 effect-three.test.line-distances.limits */
const LIMITS = { item: 3, reach: 50, pairs: 12, runs: 40 } as const;

/** @hime5 effect-three.test.line-distances.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [LIMITS.item];

/** @hime5 effect-three.test.line-distances.coordinate */
const COORDINATE = double({ min: -LIMITS.reach, max: LIMITS.reach, noNaN: true });

/** @hime5 effect-three.test.line-distances.vertex */
const VERTEX = tuple(COORDINATE, COORDINATE, COORDINATE);

/** @hime5 effect-three.test.line-distances.plan */
const PLAN = record({
  pairs: array(tuple(VERTEX, VERTEX), { minLength: 1, maxLength: LIMITS.pairs }),
});

/** @hime5 effect-three.test.line-distances.corner */
type Corner = readonly [number, number, number];

const storedDistances = ({ geometry }: Line): string =>
  String(geometry.getAttribute("lineDistance").array);

const upstreamCard = (): string =>
  Option.match(Option.fromNullishOr(new Sprite().geometry.index), {
    onNone: () => "none",
    onSome: ({ array: indices }) => String(indices),
  });

const upstreamDistances = (positions: readonly number[]): readonly string[] => {
  const geometry = (): UpstreamGeometry =>
    new UpstreamGeometry().setAttribute(
      "position",
      new Float32BufferAttribute(positions, LIMITS.item),
    );
  return [
    storedDistances(new Line(geometry()).computeLineDistances()),
    storedDistances(new LineSegments(geometry()).computeLineDistances()),
    upstreamCard(),
  ];
};

const ownStored = ({ attributes }: BufferGeometry): string =>
  Option.match(EffRecord.get(attributes, "lineDistance"), {
    onNone: () => "none",
    onSome: ({ array: along }) => String(along),
  });

const ownDistances = (positions: readonly number[]): readonly string[] => {
  const geometry = bufferGeometry({
    position: bufferAttribute(new Float32Array(positions), LIMITS.item),
  });
  return [
    ownStored(computeLineDistances(geometry)),
    ownStored(computeLineDistances(geometry, "pairs")),
    String(Option.getOrThrow(spriteGeometry().index).array),
  ];
};

const matchesUpstream = (pairs: readonly (readonly [Corner, Corner])[]): boolean => {
  const positions = EffArray.flatten(EffArray.flatten(pairs));
  return String(ownDistances(positions)) === String(upstreamDistances(positions));
};

oracleProperty({
  id: "effect-three.geometry.line-distances-match-three",
  owns: [
    "src/geometry/line-distances.ts#computeLineDistances",
    "src/geometry/primitives.ts#spriteGeometry",
  ],
  law: {
    statement:
      "The distance along a connected line and along separate lines equals what three@0.188.0 stores, and the sprite card has the same index.",
    authority: "three@0.188.0 Line, LineSegments and Sprite",
    limits: "Up to 24 vertices with coordinates in [-50, 50].",
  },
  histories: { arbitrary: PLAN, runs: LIMITS.runs, fixedSeeds: FIXED_SEEDS },
  model: () => true,
  driver: ({ pairs }, observe) => {
    observe("isSame", matchesUpstream(pairs));
  },
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.head(observations).pipe(
      Option.flatMap(({ value }) =>
        Option.fromUndefinedOr(differs("isSame", "line distances", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
