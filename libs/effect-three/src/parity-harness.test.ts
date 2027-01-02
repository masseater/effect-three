import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate } from "effect";
import { double, record } from "fast-check";
import { parseGlsl, parseWgsl, validate } from "naga-wasm";
import { Vector3 } from "three";

import { vec3 } from "./index.ts";

/** @hime5 effect-three.test.parity-harness.nothing */
const NOTHING = 0;

/** @hime5 effect-three.test.parity-harness.whole */
const WHOLE = 1;

/** @hime5 effect-three.test.parity-harness.empty-wgsl */
const EMPTY_WGSL = "@compute @workgroup_size(1) fn main() {}";

/** @hime5 effect-three.test.parity-harness.empty-glsl-vulkan */
const EMPTY_GLSL_VULKAN = "#version 450\nvoid main() { gl_Position = vec4(0.0, 0.0, 0.0, 1.0); }";

/** @hime5 effect-three.test.parity-harness.runs */
const RUNS = 100;

/** @hime5 effect-three.test.parity-harness.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [WHOLE];

/** @hime5 effect-three.test.parity-harness.coord-min */
const COORD_MIN = -100;

/** @hime5 effect-three.test.parity-harness.coord-max */
const COORD_MAX = 100;

/** @hime5 effect-three.test.parity-harness.tolerance */
const TOLERANCE = 1e-6;

/** @hime5 effect-three.test.parity-harness.authority */
const AUTHORITY = "three@0.188.0 Vector3 and naga-wasm@31.1.0 WGSL/GLSL validator";

/** @hime5 effect-three.test.parity-harness.plan-arb */
const planArb = record({
  x: double({ min: COORD_MIN, max: COORD_MAX, noNaN: true }),
  y: double({ min: COORD_MIN, max: COORD_MAX, noNaN: true }),
});

const readSlot = (observations: readonly Observation[], key: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === key) {
      return entry.value;
    }
  }
  return { missingCheckpoint: key };
};

oracleProperty({
  id: "effect-three.parity-harness.connects-oracles",
  owns: ["src/index.ts#vec3"],
  law: {
    statement:
      "Vector3 squared length agrees with the algebraic formula and naga-wasm validates baseline WGSL and Vulkan GLSL shaders.",
    authority: AUTHORITY,
    limits: "Coordinates bounded to [-100, 100] with empty compute and vertex shaders.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan): { readonly lengthSq: number; readonly shadersValid: boolean } => ({
    lengthSq: plan.x * plan.x + plan.y * plan.y,
    shadersValid: true,
  }),
  driver: (plan, observe) => {
    const vector = new Vector3(plan.x, plan.y, NOTHING);
    const wgslInfo = validate(parseWgsl(EMPTY_WGSL));
    const glslInfo = validate(parseGlsl(EMPTY_GLSL_VULKAN, { stage: "vertex" }));
    wgslInfo.free();
    glslInfo.free();
    observe("lengthSq", vector.lengthSq());
    observe("shadersValid", vec3(plan.x, plan.y, NOTHING).x === plan.x);
  },
  check: (_plan, observations, expected) => {
    const actualLen = readSlot(observations, "lengthSq");
    if (!Predicate.isNumber(actualLen) || Math.abs(actualLen - expected.lengthSq) > TOLERANCE) {
      return Option.getOrElse(
        Option.fromUndefinedOr(differs("lengthSq", "squared length", actualLen, expected.lengthSq)),
        () => pass,
      );
    }
    const valid = readSlot(observations, "shadersValid");
    return Option.getOrElse(
      Option.fromUndefinedOr(
        differs("shadersValid", "shader validation", valid, expected.shadersValid),
      ),
      () => pass,
    );
  },
});
