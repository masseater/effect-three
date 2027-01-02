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
  tslUVec2,
  tslUVec3,
  tslUniform,
  tslVec3,
  tslVec4,
  tslViewportDepthTexture,
  uintNode,
} from "./index.ts";

/** @hime5 effect-three.test.tsl-regressions.nothing */
const NOTHING = 0;

/** @hime5 effect-three.test.tsl-regressions.sample-table */
const SAMPLE = {
  quarter: 0.25,
  half: 0.5,
  n2: 2,
  n3: 3,
  n4: 4,
  n5: 5,
  n6: 6,
  n7: 7,
  n8: 8,
  n9: 9,
  n10: 10,
  n16: 16,
} as const;

/** @hime5 effect-three.test.tsl-regressions.twice */
const TWICE = 2;

/** @hime5 effect-three.test.tsl-regressions.whole */
const WHOLE = 1;

/** @hime5 effect-three.test.tsl-regressions.x-offset */
const X_OFFSET = 0;

/** @hime5 effect-three.test.tsl-regressions.y-offset */
const Y_OFFSET = 1;

/** @hime5 effect-three.test.tsl-regressions.z-offset */
const Z_OFFSET = 2;

/** @hime5 effect-three.test.tsl-regressions.twenty */
const TWENTY = 20;

/** @hime5 effect-three.test.tsl-regressions.thirty-two */
const THIRTY_TWO = 32;

/** @hime5 effect-three.test.tsl-regressions.mix-expected */
const MIX_EXPECTED = 12.5;

/** @hime5 effect-three.test.tsl-regressions.tol */
const TOL = 1e-4;

/** @hime5 effect-three.test.tsl-regressions.runs */
const RUNS = 100;

/** @hime5 effect-three.test.tsl-regressions.seeds */
const SEEDS: readonly [number] = [WHOLE];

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
  baseA: double({ min: 1, max: TWENTY, noNaN: true }),
  baseB: double({ min: 1, max: TWENTY, noNaN: true }),
  uintNum: integer({ min: 1, max: THIRTY_TWO }),
});

const validateBoth = (wgsl: string, glslVulkan: string, stage: ShaderStage): void => {
  const wgslInfo = validate(parseWgsl(wgsl));
  wgslInfo.free();
  const glslInfo = validate(parseGlsl(glslVulkan, { stage }));
  glslInfo.free();
};

const near = (actual: number | undefined, expected: number): boolean =>
  Math.abs((actual ?? NOTHING) - expected) <= TOL;

const checkFnHoistingAndNoCollision = (plan: RegressionPlan): boolean => {
  const pre = tslFn(() => {
    const first = tslFloat(plan.baseA).toVar();
    return first.add(SAMPLE.n5);
  })();
  const outArg = tslFn(() => {
    const second = tslFloat(plan.baseB).toVar();
    return second.add(pre);
  })();
  const outRecv = tslFn(() => {
    const second = tslFloat(plan.baseB).toVar();
    return pre.add(second).add(pre);
  })();
  const progArg = shaderProgram("fragment", tslVec4(outArg, NOTHING, NOTHING, WHOLE), {
    statements: outArg.statements ?? [],
  });
  const progRecv = shaderProgram("fragment", tslVec4(outRecv, NOTHING, NOTHING, WHOLE), {
    statements: outRecv.statements ?? [],
  });
  validateBoth(compileWgsl(progArg), compileGlslVulkan(progArg), "fragment");
  validateBoth(compileWgsl(progRecv), compileGlslVulkan(progRecv), "fragment");
  const expectedArg = plan.baseA + SAMPLE.n5 + plan.baseB;
  const expectedRecv = (plan.baseA + SAMPLE.n5) * TWICE + plan.baseB;
  return (
    near(evalProgram(progArg)[X_OFFSET], expectedArg) &&
    near(evalProgram(progRecv)[X_OFFSET], expectedRecv)
  );
};

const checkVectorShiftsAndUintDivMod = (plan: RegressionPlan): boolean => {
  const shI2 = tslIVec2(SAMPLE.n8, SAMPLE.n16).shiftRight(WHOLE);
  const shU2 = tslUVec2(SAMPLE.n8, SAMPLE.n16).shiftRight(WHOLE);
  const shU3 = tslUVec3(SAMPLE.n8, SAMPLE.n16, THIRTY_TWO).shiftLeft(WHOLE);
  const prog = shaderProgram(
    "fragment",
    tslVec4(tslFloat(shI2.x), tslFloat(shU2.y), tslFloat(shU3.x), WHOLE),
  );
  validateBoth(compileWgsl(prog), compileGlslVulkan(prog), "fragment");
  const uDiv = evalAst(divNode(uintNode(plan.uintNum), uintNode(SAMPLE.n2)).ast)[X_OFFSET];
  const uMod = evalAst(modNode(uintNode(plan.uintNum), uintNode(SAMPLE.n4)).ast)[X_OFFSET];
  const divSeven = evalAst(divNode(uintNode(SAMPLE.n7), uintNode(SAMPLE.n2)).ast)[X_OFFSET];
  return (
    evalAst(shI2.ast)[X_OFFSET] === SAMPLE.n4 &&
    evalAst(shU2.ast)[Y_OFFSET] === SAMPLE.n8 &&
    evalAst(shU3.ast)[X_OFFSET] === SAMPLE.n16 &&
    uDiv === Math.trunc(plan.uintNum / TWICE) &&
    uMod === plan.uintNum % SAMPLE.n4 &&
    divSeven === SAMPLE.n3
  );
};

const checkSelectMixOrderAndBroadcast = (): boolean => {
  const mixScalar = tslFloat(SAMPLE.quarter).mix(SAMPLE.n10, TWENTY);
  const mixVec = tslFloat(SAMPLE.half).mix(NOTHING, tslVec3(SAMPLE.n2, SAMPLE.n4, SAMPLE.n6));
  const mixFnVec = tslMix(NOTHING, tslVec3(SAMPLE.n2, SAMPLE.n4, SAMPLE.n6), SAMPLE.half);
  const selVec = tslBool(true).select(NOTHING, tslVec3(WHOLE, SAMPLE.n2, SAMPLE.n3));
  const prog = shaderProgram("fragment", tslVec4(mixScalar, mixVec.y, mixFnVec.zz, selVec.x));
  validateBoth(compileWgsl(prog), compileGlslVulkan(prog), "fragment");
  const evalMixVec = evalAst(mixVec.ast);
  const evalMixFn = evalAst(mixFnVec.ast);
  const evalSel = evalAst(selVec.ast);
  return (
    near(evalAst(mixScalar.ast)[X_OFFSET], MIX_EXPECTED) &&
    near(evalMixVec[Y_OFFSET], SAMPLE.n2) &&
    near(evalMixFn[Z_OFFSET], SAMPLE.n3) &&
    near(evalSel[Z_OFFSET], NOTHING)
  );
};

const checkUintLodAndViewportDepth = (): boolean => {
  const loaded = tslExpr(textureLoadNode("uTex", ivec2Node(WHOLE, SAMPLE.n2), uintNode(NOTHING)));
  const sized = tslExpr(textureSizeNode("uTex", { lod: uintNode(NOTHING) }));
  const depthNode = tslViewportDepthTexture(tslVec3(SAMPLE.half, SAMPLE.half, NOTHING).xy);
  const depthNdc = depthNode.mul(TWICE).sub(WHOLE);
  const lodProg = shaderProgram("fragment", tslVec4(loaded.x, tslFloat(sized.x), depthNdc, WHOLE), {
    bindings: [
      { name: "uTex", kind: "texture", type: "vec4", bindingIndex: 0 },
      { name: "uTex_sampler", kind: "sampler", type: "float", bindingIndex: 1 },
      { name: "tsl_viewport_depth_texture", kind: "texture", type: "vec4", bindingIndex: 2 },
      {
        name: "tsl_viewport_depth_texture_sampler",
        kind: "sampler",
        type: "float",
        bindingIndex: 3,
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
  const mat4Uni = tslUniform({ elements: new Float32Array(SAMPLE.n16) });
  const mat3Uni = tslUniform({ elements: new Float32Array(SAMPLE.n9) });
  const vec4Uni = tslUniform(new Float32Array(SAMPLE.n4));
  const vec3Uni = tslUniform(new Float32Array(SAMPLE.n3));
  const vec2Uni = tslUniform(new Float32Array(SAMPLE.n2));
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
  const fragProg = shaderProgram(
    "fragment",
    tslVec4(callFnNode(fragHelper, []), NOTHING, NOTHING, WHOLE),
    {
      helpers: [fragHelper],
    },
  );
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
    bindings: [dst.toBinding(NOTHING)],
    helpers: [compHelper],
    statements: [textureStoreStmt("uDst", helperCoord, tslVec4(WHOLE, NOTHING, NOTHING, WHOLE))],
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
    "src/tsl/dialects/wgsl-dialect.ts#WGSL_DIALECT",
    "src/tsl/dialects/glsl-dialect.ts#GLSL_VULKAN_DIALECT",
    "src/tsl/fluent/fluent.ts#createFluentExpr",
    "src/tsl/resources/builtins.ts#tslViewportDepthTexture",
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
