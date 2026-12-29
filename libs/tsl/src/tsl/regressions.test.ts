import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Option, Predicate, String as EffString } from "effect";
import { double, integer, record } from "fast-check";
import { parseGlsl, parseWgsl, validate } from "naga-wasm";
import type { ShaderStage } from "naga-wasm";

import {
  callFnNode,
  compileGlslVulkan,
  compileWgsl,
  computeKernel,
  divNode,
  evalAst,
  evalProgram,
  fnNode,
  ivec2Node,
  modNode,
  returnStmt,
  shaderProgram,
  textureLoadNode,
  textureSizeNode,
  textureStoreStmt,
  tslBool,
  tslExpr,
  tslFloat,
  tslFn,
  tslGlobalId,
  tslIVec2,
  tslMix,
  tslScreenCoordinate,
  tslStorageTexture,
  tslUniform,
  tslUVec2,
  tslUVec3,
  tslVec3,
  tslVec4,
  tslViewportDepthTexture,
  uintNode,
} from "./index.ts";

/** @hime5 effect-three.test.tsl-regressions.zero */
const ZERO = 0;

/** @hime5 effect-three.test.tsl-regressions.one */
const ONE = 1;

/** @hime5 effect-three.test.tsl-regressions.two */
const TWO = 2;

/** @hime5 effect-three.test.tsl-regressions.three */
const THREE = 3;

/** @hime5 effect-three.test.tsl-regressions.four */
const FOUR = 4;

/** @hime5 effect-three.test.tsl-regressions.five */
const FIVE = 5;

/** @hime5 effect-three.test.tsl-regressions.six */
const SIX = 6;

/** @hime5 effect-three.test.tsl-regressions.seven */
const SEVEN = 7;

/** @hime5 effect-three.test.tsl-regressions.eight */
const EIGHT = 8;

/** @hime5 effect-three.test.tsl-regressions.nine */
const NINE = 9;

/** @hime5 effect-three.test.tsl-regressions.ten */
const TEN = 10;

/** @hime5 effect-three.test.tsl-regressions.sixteen */
const SIXTEEN = 16;

/** @hime5 effect-three.test.tsl-regressions.twenty */
const TWENTY = 20;

/** @hime5 effect-three.test.tsl-regressions.thirty-two */
const THIRTY_TWO = 32;

/** @hime5 effect-three.test.tsl-regressions.quarter */
const QUARTER = 0.25;

/** @hime5 effect-three.test.tsl-regressions.half */
const HALF = 0.5;

/** @hime5 effect-three.test.tsl-regressions.mix-expected */
const MIX_EXPECTED = 12.5;

/** @hime5 effect-three.test.tsl-regressions.tol */
const TOL = 1e-4;

/** @hime5 effect-three.test.tsl-regressions.runs */
const RUNS = 100;

/** @hime5 effect-three.test.tsl-regressions.seeds */
const SEEDS: readonly [number] = [ONE];

/** @hime5 effect-three.test.tsl-regressions.authority */
const AUTHORITY =
  "Wave 1 TSL regressions: tslFn hoisting, vector shifts, uint lod, select/mix broadcast, .mix() order, uint div/mod, uniform mat3/mat4 inference, viewportDepthTexture float, and helper builtins.";

/** @hime5 effect-three.test.tsl-regressions.plan */
interface RegressionPlan {
  readonly baseA: number;
  readonly baseB: number;
  readonly uintNum: number;
}

/** @hime5 effect-three.test.tsl-regressions.arb */
const regressionPlanArb = record({
  baseA: double({ min: ONE, max: TWENTY, noNaN: true }),
  baseB: double({ min: ONE, max: TWENTY, noNaN: true }),
  uintNum: integer({ min: ONE, max: THIRTY_TWO }),
});

const validateBoth = (wgsl: string, glslVulkan: string, stage: ShaderStage): void => {
  const wgslInfo = validate(parseWgsl(wgsl));
  wgslInfo.free();
  const glslInfo = validate(parseGlsl(glslVulkan, { stage }));
  glslInfo.free();
};

const near = (actual: number | undefined, expected: number): boolean =>
  Math.abs((actual ?? ZERO) - expected) <= TOL;

const checkFnHoistingAndNoCollision = (plan: RegressionPlan): boolean => {
  const pre = tslFn(() => {
    const first = tslFloat(plan.baseA).toVar();
    return first.add(FIVE);
  })();
  const outArg = tslFn(() => {
    const second = tslFloat(plan.baseB).toVar();
    return second.add(pre);
  })();
  const outRecv = tslFn(() => {
    const second = tslFloat(plan.baseB).toVar();
    return pre.add(second).add(pre);
  })();
  const progArg = shaderProgram("fragment", tslVec4(outArg, ZERO, ZERO, ONE), {
    statements: outArg.statements ?? [],
  });
  const progRecv = shaderProgram("fragment", tslVec4(outRecv, ZERO, ZERO, ONE), {
    statements: outRecv.statements ?? [],
  });
  validateBoth(compileWgsl(progArg), compileGlslVulkan(progArg), "fragment");
  validateBoth(compileWgsl(progRecv), compileGlslVulkan(progRecv), "fragment");
  const expectedArg = plan.baseA + FIVE + plan.baseB;
  const expectedRecv = (plan.baseA + FIVE) * TWO + plan.baseB;
  return (
    near(evalProgram(progArg)[ZERO], expectedArg) && near(evalProgram(progRecv)[ZERO], expectedRecv)
  );
};

const checkVectorShiftsAndUintDivMod = (plan: RegressionPlan): boolean => {
  const shI2 = tslIVec2(EIGHT, SIXTEEN).shiftRight(ONE);
  const shU2 = tslUVec2(EIGHT, SIXTEEN).shiftRight(ONE);
  const shU3 = tslUVec3(EIGHT, SIXTEEN, THIRTY_TWO).shiftLeft(ONE);
  const prog = shaderProgram(
    "fragment",
    tslVec4(tslFloat(shI2.x), tslFloat(shU2.y), tslFloat(shU3.x), ONE),
  );
  validateBoth(compileWgsl(prog), compileGlslVulkan(prog), "fragment");
  const uDiv = evalAst(divNode(uintNode(plan.uintNum), uintNode(TWO)).ast)[ZERO];
  const uMod = evalAst(modNode(uintNode(plan.uintNum), uintNode(FOUR)).ast)[ZERO];
  const divSeven = evalAst(divNode(uintNode(SEVEN), uintNode(TWO)).ast)[ZERO];
  return (
    evalAst(shI2.ast)[ZERO] === FOUR &&
    evalAst(shU2.ast)[ONE] === EIGHT &&
    evalAst(shU3.ast)[ZERO] === SIXTEEN &&
    uDiv === Math.trunc(plan.uintNum / TWO) &&
    uMod === plan.uintNum % FOUR &&
    divSeven === THREE
  );
};

const checkSelectMixOrderAndBroadcast = (): boolean => {
  const mixScalar = tslFloat(QUARTER).mix(TEN, TWENTY);
  const mixVec = tslFloat(HALF).mix(ZERO, tslVec3(TWO, FOUR, SIX));
  const mixFnVec = tslMix(ZERO, tslVec3(TWO, FOUR, SIX), HALF);
  const selVec = tslBool(true).select(ZERO, tslVec3(ONE, TWO, THREE));
  const prog = shaderProgram("fragment", tslVec4(mixScalar, mixVec.y, mixFnVec.zz, selVec.x));
  validateBoth(compileWgsl(prog), compileGlslVulkan(prog), "fragment");
  const evalMixVec = evalAst(mixVec.ast);
  const evalMixFn = evalAst(mixFnVec.ast);
  const evalSel = evalAst(selVec.ast);
  return (
    near(evalAst(mixScalar.ast)[ZERO], MIX_EXPECTED) &&
    near(evalMixVec[ONE], TWO) &&
    near(evalMixFn[TWO], THREE) &&
    near(evalSel[TWO], ZERO)
  );
};

const checkUintLodAndViewportDepth = (): boolean => {
  const loaded = tslExpr(textureLoadNode("uTex", ivec2Node(ONE, TWO), uintNode(ZERO)));
  const sized = tslExpr(textureSizeNode("uTex", { lod: uintNode(ZERO) }));
  const depthNode = tslViewportDepthTexture(tslVec3(HALF, HALF, ZERO).xy);
  const depthNdc = depthNode.mul(TWO).sub(ONE);
  const lodProg = shaderProgram("fragment", tslVec4(loaded.x, tslFloat(sized.x), depthNdc, ONE), {
    bindings: [
      { name: "uTex", kind: "texture", type: "vec4", bindingIndex: ZERO },
      { name: "uTex_sampler", kind: "sampler", type: "float", bindingIndex: ONE },
      { name: "tsl_viewport_depth_texture", kind: "texture", type: "vec4", bindingIndex: TWO },
      {
        name: "tsl_viewport_depth_texture_sampler",
        kind: "sampler",
        type: "float",
        bindingIndex: THREE,
      },
    ],
  });
  const wgsl = compileWgsl(lodProg);
  const glslVulkan = compileGlslVulkan(lodProg);
  validateBoth(wgsl, glslVulkan, "fragment");
  return (
    depthNdc.ast.op === "binary" &&
    EffString.includes("tsl_viewport_depth_texture_sampler")(wgsl) &&
    EffString.includes("int(0u)")(glslVulkan)
  );
};

const checkUniformInference = (): boolean => {
  const mat4Uni = tslUniform({ elements: new Float32Array(SIXTEEN) });
  const mat3Uni = tslUniform({ elements: new Float32Array(NINE) });
  const vec4Uni = tslUniform(new Float32Array(FOUR));
  const vec3Uni = tslUniform(new Float32Array(THREE));
  const vec2Uni = tslUniform(new Float32Array(TWO));
  return (
    mat4Uni.type === "mat4" &&
    mat3Uni.type === "mat3" &&
    vec4Uni.type === "vec4" &&
    vec3Uni.type === "vec3" &&
    vec2Uni.type === "vec2"
  );
};

const checkFragHelperBuiltin = (): boolean => {
  const fragHelper = fnNode("readCoordX", [], {
    returnType: "float",
    body: [returnStmt(tslScreenCoordinate().x)],
  });
  const fragProg = shaderProgram("fragment", tslVec4(callFnNode(fragHelper, []), ZERO, ZERO, ONE), {
    helpers: [fragHelper],
  });
  const fragWgsl = compileWgsl(fragProg);
  validateBoth(fragWgsl, compileGlslVulkan(fragProg), "fragment");
  return EffString.includes("var<private> tsl_screen_coord: vec4<f32>;")(fragWgsl);
};

const checkComputeHelperBuiltin = (): boolean => {
  const compHelper = fnNode("readGidXy", [], {
    returnType: "uvec2",
    body: [returnStmt(tslGlobalId().xy)],
  });
  const dst = tslStorageTexture("uDst", "rgba16float");
  const helperCoord = tslUVec2(callFnNode(compHelper, []));
  const compProg = computeKernel("main", {
    bindings: [dst.toBinding(ZERO)],
    helpers: [compHelper],
    statements: [textureStoreStmt("uDst", helperCoord, tslVec4(ONE, ZERO, ZERO, ONE))],
  });
  const compWgsl = compileWgsl(compProg);
  validateBoth(compWgsl, compileGlslVulkan(compProg), "compute");
  return EffString.includes("var<private> tsl_global_id: vec3<u32>;")(compWgsl);
};

const checkHelperBuiltins = (): boolean => checkFragHelperBuiltin() && checkComputeHelperBuiltin();

const checkObs = (observations: readonly Observation[], expectedOk: boolean): Verdict => {
  for (const item of observations) {
    if (!Predicate.isBoolean(item.value) || item.value !== expectedOk) {
      return Option.fromUndefinedOr(
        differs(item.checkpoint, item.checkpoint, item.value, expectedOk),
      ).pipe(Option.getOrElse(() => pass));
    }
  }
  return pass;
};

oracleProperty({
  id: "effect-three.tsl.wave1-regressions",
  owns: [
    "src/tsl/scope-state.ts#hoistExprDependencies",
    "src/tsl/wgsl-dialect.ts#WGSL_DIALECT",
    "src/tsl/glsl-dialect.ts#GLSL_VULKAN_DIALECT",
    "src/tsl/fluent.ts#createFluentExpr",
    "src/tsl/builtins.ts#tslViewportDepthTexture",
  ],
  law: {
    statement:
      "All 9 Wave 1 TSL regressions validate through naga-wasm in WGSL and Vulkan GLSL 450 and match CPU evaluation.",
    authority: AUTHORITY,
    limits: "baseA, baseB in [1, 20], uintNum in [1, 32].",
  },
  histories: { arbitrary: regressionPlanArb, runs: RUNS, fixedSeeds: SEEDS },
  model: () => ({ ok: true }),
  driver: (plan, observe) => {
    observe("fnHoisting", checkFnHoistingAndNoCollision(plan));
    observe("vectorShiftsAndUintDivMod", checkVectorShiftsAndUintDivMod(plan));
    observe("selectMixOrder", checkSelectMixOrderAndBroadcast());
    observe("uintLodAndViewportDepth", checkUintLodAndViewportDepth());
    observe("uniformInference", checkUniformInference());
    observe("helperBuiltins", checkHelperBuiltins());
  },
  check: (_plan, observations, expected) => checkObs(observations, expected.ok),
});
