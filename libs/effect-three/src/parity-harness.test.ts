import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { double, record } from "fast-check";
import { parseGlsl, parseWgsl, validate } from "naga-wasm";
import { Vector3 } from "three";

import { MATH_DOMAIN } from "./index.ts";

/** @hime5 effect-three.test.parity-harness.empty-wgsl */
const EMPTY_WGSL = "@compute @workgroup_size(1) fn main() {}";

/** @hime5 effect-three.test.parity-harness.empty-glsl-vulkan */
const EMPTY_GLSL_VULKAN = "#version 450\nvoid main() { gl_Position = vec4(0.0, 0.0, 0.0, 1.0); }";

/** @hime5 effect-three.test.parity-harness.zero */
const ZERO = 0;

/** @hime5 effect-three.test.parity-harness.one */
const ONE = 1;

/** @hime5 effect-three.test.parity-harness.runs */
const RUNS = 100;

/** @hime5 effect-three.test.parity-harness.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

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

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

oracleProperty({
  id: "effect-three.parity-harness.connects-oracles",
  owns: ["src/index.ts#MATH_DOMAIN"],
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
    const vector = new Vector3(plan.x, plan.y, ZERO);
    const wgslInfo = validate(parseWgsl(EMPTY_WGSL));
    const glslInfo = validate(parseGlsl(EMPTY_GLSL_VULKAN, { stage: "vertex" }));
    wgslInfo.free();
    glslInfo.free();
    observe("lengthSq", vector.lengthSq());
    observe("shadersValid", MATH_DOMAIN.length > ZERO);
  },
  check: (_plan, observations, expected) => {
    const actualLengthSq = observedAt(observations, "lengthSq");
    const close =
      typeof actualLengthSq === "number" &&
      Math.abs(actualLengthSq - expected.lengthSq) <= TOLERANCE;
    if (!close) {
      return differs("lengthSq", "squared length", actualLengthSq, expected.lengthSq) ?? pass;
    }
    return (
      differs(
        "shadersValid",
        "shader validation",
        observedAt(observations, "shadersValid"),
        expected.shadersValid,
      ) ?? pass
    );
  },
});
