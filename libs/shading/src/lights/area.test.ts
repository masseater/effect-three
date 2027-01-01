import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as EffArray, Option } from "effect";
import { double, record } from "fast-check";

import { evaluateLightContribution, rectAreaLight } from "./index.ts";

/** @hime5 effect-three.test.area.formula */
const FORMULA = { half: 0.5, one: 1, two: 2, tolerance: 0.01, runs: 200 } as const;

/** @hime5 effect-three.test.area.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [FORMULA.one];

/** @hime5 effect-three.test.area.plan */
interface Plan {
  readonly width: number;
  readonly height: number;
  readonly distance: number;
}

const wing = (near: number, far: number): number => {
  const reach = Math.sqrt(FORMULA.one + near * near);
  return (near / reach) * Math.atan(far / reach);
};

oracleProperty({
  id: "effect-three.lights.area-light-form-factor",
  owns: [
    "src/lights/evaluation.ts#evaluateRectAreaLtc",
    "src/lights/evaluation.ts#evaluateAreaLobe",
  ],
  law: {
    statement: "A panel facing a surface lights it by the exact form factor of a rectangle.",
    authority: "Form factor of a parallel rectangle, Howell catalogue C-11",
    limits: "Panels of 0.2 to 4 units at 1 to 5 units, centred above the surface.",
  },
  histories: {
    arbitrary: record<Plan>({
      width: double({ min: 0.2, max: 4, noNaN: true }),
      height: double({ min: 0.2, max: 4, noNaN: true }),
      distance: double({ min: 1, max: 5, noNaN: true }),
    }),
    runs: FORMULA.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: ({ width, height, distance }) => {
    const across = (width * FORMULA.half) / distance;
    const along = (height * FORMULA.half) / distance;
    return ((wing(across, along) + wing(along, across)) * FORMULA.two) / Math.PI;
  },
  driver: ({ width, height, distance }, observe) => {
    const light = rectAreaLight({ width, height, position: { x: 0, y: distance, zz: 0 } });
    const lit = evaluateLightContribution(light, { x: 0, y: 0, zz: 0 }, { x: 0, y: 1, zz: 0 });
    observe("red", lit.red);
  },
  check: (_plan, observations, expected) =>
    EffArray.head(observations).pipe(
      Option.flatMap(({ value }) => {
        const gap = Math.abs(Number(value) - expected);
        return Option.fromUndefinedOr(
          differs("red", "panel light", gap <= FORMULA.tolerance, true),
        );
      }),
      Option.getOrElse(() => pass),
    ),
});
