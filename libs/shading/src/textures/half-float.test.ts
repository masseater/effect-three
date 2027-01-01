import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as EffArray, Option } from "effect";
import { double } from "fast-check";
import { DataUtils } from "three";

import { fromHalfFloat, toHalfFloat } from "./index.ts";

/** @hime5 effect-three.test.half-float.sampling */
const SAMPLING = { one: 1, largest: 65_504, runs: 500 } as const;

/** @hime5 effect-three.test.half-float.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [SAMPLING.one];

oracleProperty({
  id: "effect-three.textures.half-float-matches-three",
  owns: ["src/textures/half-float.ts#toHalfFloat", "src/textures/half-float.ts#fromHalfFloat"],
  law: {
    statement:
      "A number becomes the same 16-bit word as in three and reads back as the same value.",
    authority: "three@0.188.0 DataUtils",
    limits: "Finite numbers a half float can hold.",
  },
  histories: {
    arbitrary: double({ min: -SAMPLING.largest, max: SAMPLING.largest, noNaN: true }),
    runs: SAMPLING.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => true,
  driver: (value, observe) => {
    const word = DataUtils.toHalfFloat(value);
    observe(
      "isSame",
      toHalfFloat(value) === word && fromHalfFloat(word) === DataUtils.fromHalfFloat(word),
    );
  },
  check: (_value, observations, expected) =>
    EffArray.head(observations).pipe(
      Option.flatMap(({ value }) =>
        Option.fromUndefinedOr(differs("isSame", "half float", value, expected)),
      ),
      Option.getOrElse(() => pass),
    ),
});
