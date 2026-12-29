import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate, String as EffString } from "effect";
import { double, record } from "fast-check";
import { parseGlsl, parseWgsl, validate } from "naga-wasm";

import {
  addNode,
  atomicAddStmt,
  barrierStmt,
  compileGlsl300,
  compileGlslVulkan,
  compileWgsl,
  computeKernel,
  dotNode,
  evalAst,
  floatNode,
  mixNode,
  mulNode,
  shaderProgram,
  uintNode,
  uniformNode,
  vec3Node,
  vec4Node,
} from "./index.ts";

/** @hime5 effect-three.test.tsl.zero */
const ZERO = 0;

/** @hime5 effect-three.test.tsl.one */
const ONE = 1;

/** @hime5 effect-three.test.tsl.coord-min */
const COORD_MIN = -20;

/** @hime5 effect-three.test.tsl.coord-max */
const COORD_MAX = 20;

/** @hime5 effect-three.test.tsl.runs */
const RUNS = 100;

/** @hime5 effect-three.test.tsl.tol */
const TOL = 1e-5;

/** @hime5 effect-three.test.tsl.authority */
const AUTHORITY =
  "TSL AST evaluation matches algebraic semantics and naga-wasm validates WGSL/GLSL";

/** @hime5 effect-three.test.tsl.plan */
interface TslPlan {
  readonly ax: number;
  readonly ay: number;
  readonly az: number;
  readonly scalar: number;
  readonly alpha: number;
}

/** @hime5 effect-three.test.tsl.fixed-seeds */
const FIXED_SEEDS: readonly [number] = [ONE];

/** @hime5 effect-three.test.tsl.plan-arb */
const tslPlanArb = record({
  ax: double({ min: COORD_MIN, max: COORD_MAX, noNaN: true }),
  ay: double({ min: COORD_MIN, max: COORD_MAX, noNaN: true }),
  az: double({ min: COORD_MIN, max: COORD_MAX, noNaN: true }),
  scalar: double({ min: COORD_MIN, max: COORD_MAX, noNaN: true }),
  alpha: double({ min: ZERO, max: ONE, noNaN: true }),
});

const validateWithNaga = (wgsl: string, glslVulkan: string): void => {
  const wgslInfo = validate(parseWgsl(wgsl));
  wgslInfo.free();
  const glslInfo = validate(parseGlsl(glslVulkan, { stage: "fragment" }));
  glslInfo.free();
};

const validateShaderCode = (plan: TslPlan): boolean => {
  const fragProgram = shaderProgram(
    "fragment",
    vec4Node(plan.alpha, ONE - plan.alpha, { zz: ZERO, ww: ONE }),
  );
  const wgsl = compileWgsl(fragProgram);
  const glslVulkan = compileGlslVulkan(fragProgram);
  validateWithNaga(wgsl, glslVulkan);
  const kernel = computeKernel("main", {
    bindings: [
      { name: "counters", kind: "storage", type: "uint", bindingIndex: ZERO, atomic: true },
    ],
    statements: [
      atomicAddStmt("counters", uintNode(ZERO), uintNode(ONE)),
      barrierStmt("workgroup"),
    ],
  });
  const kernelWgsl = compileWgsl(kernel);
  const kernelInfo = validate(parseWgsl(kernelWgsl));
  kernelInfo.free();
  return (
    EffString.includes("#version 300 es")(compileGlsl300(fragProgram)) &&
    EffString.includes("workgroupBarrier();")(kernelWgsl) &&
    EffString.includes("atomicAdd(&counters[0u], 1u);")(kernelWgsl)
  );
};

const runTslParity = (plan: TslPlan): Readonly<{ evalDelta: number; shadersValid: boolean }> => {
  const vecExpr = vec3Node(plan.ax, plan.ay, plan.az);
  const dotExpr = dotNode(vecExpr, uniformNode("vec3", "basis"));
  const mixExpr = mixNode(
    floatNode(ZERO),
    mulNode(dotExpr, floatNode(plan.scalar)),
    floatNode(plan.alpha),
  );
  const sumExpr = addNode(mixExpr, floatNode(ONE));
  const out = evalAst(sumExpr.ast, {
    uniforms: { basis: [ONE, ZERO, ONE] },
    attributes: {},
    varyings: {},
  });
  const expected = (plan.ax + plan.az) * plan.scalar * plan.alpha + ONE;
  return {
    evalDelta: Math.abs((out[ZERO] ?? ZERO) - expected),
    shadersValid: validateShaderCode(plan),
  };
};

const readTslObs = (observations: readonly Observation[], key: string): unknown => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      return item.value;
    }
  }
  return Number.NaN;
};

oracleProperty({
  id: "effect-three.tsl.evaluates-and-validates-wgsl-glsl",
  owns: [
    "src/tsl/eval.ts#evalAst",
    "src/tsl/wgsl.ts#compileWgsl",
    "src/tsl/glsl.ts#compileGlslVulkan",
  ],
  law: {
    statement:
      "TSL AST evaluation matches the closed-form formula and naga-wasm validates emitted WGSL and Vulkan GLSL 450.",
    authority: AUTHORITY,
    limits: "Coordinates in [-20, 20], alpha in [0, 1].",
  },
  histories: {
    arbitrary: tslPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ maxDelta: TOL, shadersValid: true }),
  driver: (plan, observe) => {
    const res = runTslParity(plan);
    observe("evalOk", res.evalDelta <= TOL);
    observe("shadersValid", res.shadersValid);
  },
  check: (_plan, observations, expected) => {
    const evalOk = readTslObs(observations, "evalOk");
    const shadersValid = readTslObs(observations, "shadersValid");
    if (!Predicate.isBoolean(evalOk) || evalOk !== expected.shadersValid) {
      return Option.fromUndefinedOr(differs("evalOk", "evalOk", evalOk, true)).pipe(
        Option.getOrElse(() => pass),
      );
    }
    if (!Predicate.isBoolean(shadersValid) || shadersValid !== expected.shadersValid) {
      return Option.fromUndefinedOr(
        differs("shadersValid", "shadersValid", shadersValid, true),
      ).pipe(Option.getOrElse(() => pass));
    }
    return pass;
  },
});
