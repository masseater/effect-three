import { tslVec3 } from "@effect-three/tsl/tsl";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as EffArray, Option } from "effect";
import { double, record } from "fast-check";

import { applyToneMapping, customToneMapping } from "./index.ts";

/** @hime5 effect-three.test.custom-tone.curve */
const CURVE = { knee: 0.35, tint: 0.6, runs: 100, tolerance: 1e-9, dark: 0 } as const;

/** @hime5 effect-three.test.custom-tone.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [CURVE.runs];

/** @hime5 effect-three.test.custom-tone.light */
const LIGHT = double({ min: 0, max: 8, noNaN: true });

/** @hime5 effect-three.test.custom-tone.plans */
const PLANS = record({
  red: LIGHT,
  green: LIGHT,
  blue: LIGHT,
  exposure: double({ min: -1, max: 4, noNaN: true }),
});

const bend = (channel: number, exposure: number): number => {
  const lit = channel * Math.max(CURVE.dark, exposure);
  return (lit / (lit + CURVE.knee)) * CURVE.tint;
};

oracleProperty({
  id: "effect-three.renderer.custom-tone",
  owns: ["src/output-color/tone-mapping.ts#applyToneMapping"],
  law: {
    statement: "A tone curve of the user shades each channel with the exposure it is given.",
    authority: "three@0.188.0 ToneMappingNode with CustomToneMapping",
    limits: "Light of 0 to 8 and exposure of -1 to 4, where negative exposure counts as 0.",
  },
  histories: { arbitrary: PLANS, runs: CURVE.runs, fixedSeeds: FIXED_SEEDS },
  model: ({ red, green, blue, exposure }) => [
    bend(red, exposure),
    bend(green, exposure),
    bend(blue, exposure),
  ],
  driver: ({ red, green, blue, exposure }, observe) => {
    const tone = customToneMapping("knee", (color, light) => {
      const lit = tslVec3(color).mul(light);
      return tslVec3(lit.div(lit.add(CURVE.knee)).mul(CURVE.tint));
    });
    const shaded = applyToneMapping(tone, { red, green, blue }, exposure);
    observe("channel", shaded.red);
    observe("channel", shaded.green);
    observe("channel", shaded.blue);
  },
  check: (_plan, observations: readonly Observation[], expected) =>
    EffArray.findFirst(
      EffArray.zip(observations, expected),
      ([{ value }, wanted]) => Math.abs(Number(value) - wanted) > CURVE.tolerance,
    ).pipe(
      Option.flatMap(([{ value }, wanted]) =>
        Option.fromUndefinedOr(differs("channel", "channel", value, wanted)),
      ),
      Option.getOrElse(() => pass),
    ),
});
