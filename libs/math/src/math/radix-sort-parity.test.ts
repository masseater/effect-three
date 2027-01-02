import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";
import { array, boolean, double, integer, oneof, record } from "fast-check";
import { radixSort as threeRadixSort } from "three/addons/utils/SortUtils.js";

import { radixSort } from "./radix-sort.ts";

/** @hime5 effect-three.test.radix-sort-parity.plan */
const PLAN = { runs: 200 } as const;

/** @hime5 effect-three.test.radix-sort-parity.seed */
const FIRST_SEED = 1;

/** @hime5 effect-three.test.radix-sort-parity.seeds */
const FIXED_SEEDS = [FIRST_SEED];

/** @hime5 effect-three.test.radix-sort-parity.key */
const keyArb = oneof(
  integer({ min: 0, max: 6 }),
  integer(),
  double({ min: 0, max: 4e9, noNaN: true }),
);

/** @hime5 effect-three.test.radix-sort-parity.case */
const caseArb = record({
  keys: array(keyArb, { maxLength: 300 }),
  reversed: boolean(),
});

/** @hime5 effect-three.test.radix-sort-parity.plan-shape */
interface SortCase {
  readonly keys: readonly number[];
  readonly reversed: boolean;
}

/** @hime5 effect-three.test.radix-sort-parity.tagged */
interface Tagged {
  readonly rank: number;
  readonly from: number;
}

const compare = ({ keys, reversed }: SortCase): Readonly<Record<string, boolean>> => {
  const items = EffArray.map((rank: number, from): Tagged => ({ rank, from }))(keys);
  const upstream = [...items];
  threeRadixSort(upstream, { get: ({ rank }) => rank, reversed });
  const own = radixSort(items, { key: ({ rank }) => rank, reversed });
  return {
    sorted:
      own.length === upstream.length &&
      pipe(
        upstream,
        EffArray.every((item, slot) => own[slot] === item),
      ),
  };
};

oracleProperty({
  id: "effect-three.math.radix-sort-matches-three",
  owns: ["src/math/radix-sort.ts#radixSort"],
  law: {
    statement:
      "Sorting by a 32-bit key keeps the order of equal keys and matches three@0.188.0, forwards and reversed.",
    authority: "three@0.188.0 examples/jsm/utils/SortUtils.js",
    limits: "Up to 300 items, including negative and fractional keys.",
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
        Option.fromUndefinedOr(differs(checkpoint, "three order", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
