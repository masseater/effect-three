import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Option } from "effect";
import { constantFrom, integer, record } from "fast-check";

import {
  compileGlsl300,
  compileWgsl,
  evalProgram,
  shaderProgram,
  tslFloat,
  tslFn,
  tslUniform,
  tslVec4,
} from "./index.ts";

/** @hime5 effect-three.test.share.runs */
const RUNS = 100;

/** @hime5 effect-three.test.share.nums */
const PROBE = {
  zero: 0,
  one: 1,
  two: 2,
  minDoublings: 12,
  maxDoublings: 24,
  maxShaderLength: 4000,
} as const;

const SEEDS: readonly [number] = [PROBE.one];

/** @hime5 effect-three.test.share.authority */
const AUTHORITY =
  "Arithmetic in TypeScript gives the value, and a shader computes an expression once however often it is used.";

/** @hime5 effect-three.tsl.share.share-plan */
interface SharePlan {
  readonly doublings: number;
  readonly start: number;
}

/** @hime5 effect-three.test.share.plan-arbitrary */
const PLAN_ARBITRARY = record({
  doublings: integer({ min: PROBE.minDoublings, max: PROBE.maxDoublings }),
  start: constantFrom(PROBE.one, PROBE.two),
});

const doubledProgram = (plan: SharePlan): ReturnType<typeof shaderProgram> => {
  let total = tslFloat(tslUniform(plan.start, "float", "uStart"));
  for (let step = PROBE.zero; step < plan.doublings; step += PROBE.one) {
    total = tslFloat(total.add(total));
  }
  return shaderProgram("fragment", tslVec4(total));
};

const readDoubled = (plan: SharePlan): number => {
  const [red = PROBE.zero] = evalProgram(doubledProgram(plan), {
    uniforms: { uStart: [plan.start] },
  });
  return red;
};

const isShort = (plan: SharePlan): boolean => {
  const program = doubledProgram(plan);
  return (
    compileWgsl(program).length < PROBE.maxShaderLength &&
    compileGlsl300(program).length < PROBE.maxShaderLength
  );
};

const squareNext = (value: ReturnType<typeof tslFloat>): ReturnType<typeof tslFloat> => {
  const next = tslFloat(value.add(PROBE.one));
  return tslFloat(next.mul(next));
};

const readChangedVariable = (plan: SharePlan): number => {
  const built = tslFn(() => {
    const value = tslFloat(plan.start).toVar();
    value.assign(squareNext(value));
    value.assign(squareNext(value));
    return tslVec4(value);
  })();
  const program = shaderProgram("fragment", tslVec4(built), {
    statements: built.statements ?? [],
  });
  const [red = PROBE.zero] = evalProgram(program);
  return red;
};

const expectedChanged = (start: number): number =>
  ((start + PROBE.one) ** PROBE.two + PROBE.one) ** PROBE.two;

const checkObservations = (
  observations: readonly Observation[],
  expected: Readonly<Record<string, unknown>>,
): Verdict => {
  for (const { checkpoint, value } of observations) {
    const wanted = expected[checkpoint];
    if (value !== wanted) {
      return Option.getOrElse(
        Option.fromUndefinedOr(differs(checkpoint, checkpoint, value, wanted)),
        () => pass,
      );
    }
  }
  return pass;
};

oracleProperty({
  id: "effect-three.tsl.repeated-expressions-are-shared",
  owns: [
    "src/tsl/dialects/share.ts#shareProgramExprs",
    "src/tsl/dialects/share.ts#shareRepeatedExprs",
  ],
  law: {
    statement:
      "An expression used many times is written once in the shader, keeps its value, and is read again after a variable in it changes.",
    authority: AUTHORITY,
    limits: "12 to 24 doublings and two assignments of one variable.",
  },
  histories: { arbitrary: PLAN_ARBITRARY, runs: RUNS, fixedSeeds: SEEDS },
  model: (plan) => ({
    value: plan.start * PROBE.two ** plan.doublings,
    short: true,
    changed: expectedChanged(plan.start),
  }),
  driver: (plan, observe) => {
    observe("value", readDoubled(plan));
    observe("short", isShort(plan));
    observe("changed", readChangedVariable(plan));
  },
  check: (_plan, observations, expected) => checkObservations(observations, { ...expected }),
});
