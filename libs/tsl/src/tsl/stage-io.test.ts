import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Option, Predicate, String as EffString } from "effect";
import { double, record } from "fast-check";
import { parseGlsl, parseWgsl, validate } from "naga-wasm";
import type { ShaderStage } from "naga-wasm";

import {
  addNode,
  assignStmt,
  attributeNode,
  boolNode,
  callFnNode,
  compileGlsl300,
  compileGlslVulkan,
  compileWgsl,
  composeVec4,
  computeKernel,
  evalProgram,
  floatNode,
  fnNode,
  gtNode,
  ifStmt,
  intNode,
  lengthNode,
  letStmt,
  loopStmt,
  mulNode,
  normalizeNode,
  returnStmt,
  shaderProgram,
  switchStmt,
  varRefNode,
  varyingNode,
  vec4FromVec3,
  vec4Node,
} from "./index.ts";

/** @hime5 effect-three.test.stage-io.zero */
const ZERO = 0;

/** @hime5 effect-three.test.stage-io.one */
const ONE = 1;

/** @hime5 effect-three.test.stage-io.two */
const TWO = 2;

/** @hime5 effect-three.test.stage-io.five */
const FIVE = 5;

/** @hime5 effect-three.test.stage-io.shadow */
const SHADOW_VAL = 99;

/** @hime5 effect-three.test.stage-io.leak-guard */
const LEAK_VAL = 77;

/** @hime5 effect-three.test.stage-io.min-val */
const MIN_VAL = -10;

/** @hime5 effect-three.test.stage-io.max-val */
const MAX_VAL = 10;

/** @hime5 effect-three.test.stage-io.runs */
const RUNS = 100;

/** @hime5 effect-three.test.stage-io.tol */
const TOL = 1e-5;

/** @hime5 effect-three.test.stage-io.seeds */
const SEEDS: readonly [number] = [ONE];

/** @hime5 effect-three.test.stage-io.authority */
const AUTHORITY =
  "Entry early returns, vertex varying reads, and evalProgram lexical scopes match WGSL/GLSL and naga-wasm.";

/** @hime5 effect-three.test.stage-io.plan */
interface StageIoPlan {
  readonly base: number;
  readonly gain: number;
}

/** @hime5 effect-three.test.stage-io.arb */
const stageIoArb = record({
  base: double({ min: MIN_VAL, max: MAX_VAL, noNaN: true }),
  gain: double({ min: ONE, max: FIVE, noNaN: true }),
});

const validateStageModule = (wgsl: string, glsl: string, stage: ShaderStage): void => {
  const wgslModule = validate(parseWgsl(wgsl));
  wgslModule.free();
  const glslModule = validate(parseGlsl(glsl, { stage }));
  glslModule.free();
};

const buildVertexEarlyProgram = (): ReturnType<typeof shaderProgram> => {
  const posAttr = attributeNode("vec3", "position");
  const normAttr = attributeNode("vec3", "normal");
  const vNormRead = varyingNode("vec3", "vNorm");
  const earlyPos = vec4FromVec3(vNormRead, floatNode(ONE));
  const fallbackPos = vec4FromVec3(posAttr, varRefNode("float", "normLen"));
  const hasLen = gtNode(varRefNode("float", "normLen"), floatNode(ZERO));
  const earlyBranch = ifStmt(hasLen, [returnStmt(earlyPos)]);
  return shaderProgram("vertex", fallbackPos, {
    attributes: [
      { name: "position", type: "vec3", location: ZERO },
      { name: "normal", type: "vec3", location: ONE },
    ],
    varyings: [{ name: "vNorm", type: "vec3", location: ZERO }],
    statements: [
      assignStmt("vNorm", normalizeNode(normAttr)),
      letStmt("normLen", lengthNode(vNormRead)),
      earlyBranch,
    ],
  });
};

const buildHelperAndEarlyFragment = (): ReturnType<typeof shaderProgram> => {
  const unitVec = vec4Node(ONE, ONE, { zz: ONE, ww: ONE });
  const scaledExpr = mulNode(varRefNode("vec4", "color"), unitVec);
  const scaleHelper = fnNode(
    "scaleRgb",
    [
      { name: "color", type: "vec4" },
      { name: "factor", type: "float" },
    ],
    { returnType: "vec4", body: [returnStmt(scaledExpr)] },
  );
  const scaled = callFnNode(scaleHelper, [
    vec4Node(ONE, ZERO, { zz: ZERO, ww: ONE }),
    floatNode(ONE),
  ]);
  const earlyVec = composeVec4(floatNode(ONE), floatNode(ZERO), {
    zz: floatNode(ONE),
    ww: floatNode(ONE),
  });
  return shaderProgram("fragment", vec4Node(ZERO, ZERO, { zz: ZERO, ww: ONE }), {
    helpers: [scaleHelper],
    statements: [letStmt("tinted", scaled), ifStmt(boolNode(true), [returnStmt(earlyVec)])],
  });
};

const buildEarlyComputeKernel = (): ReturnType<typeof computeKernel> => {
  const stopEarly = returnStmt(floatNode(ZERO));
  return computeKernel("main", {
    statements: [ifStmt(boolNode(true), [stopEarly])],
  });
};

const buildScopeBlockStmts = (plan: StageIoPlan): readonly ReturnType<typeof letStmt>[] => {
  const incAcc = addNode(varRefNode("float", "acc"), floatNode(ONE));
  const addIdx = addNode(varRefNode("float", "acc"), varRefNode("float", "loopIdx"));
  const shadowLet = letStmt("outerVal", floatNode(SHADOW_VAL));
  const leakLet = letStmt("innerOnly", floatNode(LEAK_VAL));
  const loopTmp = letStmt("tmp", floatNode(FIVE));
  const caseLet = letStmt("caseLocal", floatNode(LEAK_VAL));
  const switched = switchStmt(
    intNode(ONE),
    [{ match: ONE, body: [caseLet, assignStmt("acc", incAcc)] }],
    [],
  );
  return [
    letStmt("outerVal", floatNode(plan.base)),
    letStmt("acc", floatNode(ZERO)),
    ifStmt(boolNode(true), [shadowLet, leakLet, assignStmt("acc", incAcc)]),
    loopStmt(TWO, "loopIdx", [loopTmp, assignStmt("acc", addIdx)]),
    switched,
    assignStmt("vOut", floatNode(plan.gain)),
  ];
};

const buildScopeProgram = (plan: StageIoPlan): ReturnType<typeof shaderProgram> => {
  const leakedSum = addNode(
    addNode(varRefNode("float", "innerOnly"), varRefNode("float", "loopIdx")),
    addNode(varRefNode("float", "caseLocal"), varyingNode("float", "acc")),
  );
  const output = composeVec4(varRefNode("float", "outerVal"), varRefNode("float", "acc"), {
    zz: varyingNode("float", "vOut"),
    ww: leakedSum,
  });
  return shaderProgram("vertex", output, {
    varyings: [{ name: "vOut", type: "float", location: ZERO }],
    statements: buildScopeBlockStmts(plan),
  });
};

const checkVertexAndFragmentEmission = (): boolean => {
  const vertProg = buildVertexEarlyProgram();
  const fragProg = buildHelperAndEarlyFragment();
  const compProg = buildEarlyComputeKernel();
  const vertWgsl = compileWgsl(vertProg);
  const vertVulkan = compileGlslVulkan(vertProg);
  const fragVulkan = compileGlslVulkan(fragProg);
  validateStageModule(vertWgsl, vertVulkan, "vertex");
  validateStageModule(compileWgsl(fragProg), fragVulkan, "fragment");
  validateStageModule(compileWgsl(compProg), compileGlslVulkan(compProg), "compute");
  return (
    EffString.includes("length(out_vert.vNorm)")(vertWgsl) &&
    EffString.includes("out_vert.position = vec4<f32>(out_vert.vNorm, 1.0);\nreturn out_vert;")(
      vertWgsl,
    ) &&
    EffString.includes("gl_Position = vec4(vNorm, 1.0);\nreturn;")(vertVulkan) &&
    EffString.includes("gl_Position = vec4(vNorm, 1.0);\nreturn;")(compileGlsl300(vertProg)) &&
    EffString.includes("return (color * vec4(1.0, 1.0, 1.0, 1.0));")(fragVulkan) &&
    EffString.includes("fragColor = vec4(1.0, 0.0, 1.0, 1.0);\nreturn;")(fragVulkan)
  );
};

const checkScopeEvaluation = (plan: StageIoPlan): boolean => {
  const scopeOut = evalProgram(buildScopeProgram(plan));
  const vertOut = evalProgram(buildVertexEarlyProgram(), {
    attributes: { position: [ZERO, ZERO, ZERO], normal: [ZERO, FIVE, ZERO] },
  });
  const baseDelta = Math.abs((scopeOut[ZERO] ?? ZERO) - plan.base);
  const accDelta = Math.abs((scopeOut[ONE] ?? ZERO) - (TWO + ONE));
  const varyingDelta = Math.abs((scopeOut[TWO] ?? ZERO) - plan.gain);
  const leakDelta = Math.abs(scopeOut[TWO + ONE] ?? ONE);
  const vertNormDelta = Math.abs((vertOut[ONE] ?? ZERO) - ONE);
  return Math.max(baseDelta, accDelta, varyingDelta, leakDelta, vertNormDelta) <= TOL;
};

const verifyStageIoObs = (observations: readonly Observation[], expectedOk: boolean): Verdict => {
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
  id: "effect-three.tsl.stage-io-early-return-and-lexical-scope",
  owns: [
    "src/tsl/glsl.ts#compileGlslVulkan",
    "src/tsl/glsl.ts#compileGlsl300",
    "src/tsl/wgsl.ts#compileWgsl",
    "src/tsl/eval.ts#evalProgram",
  ],
  law: {
    statement:
      "Early returnStmt, vertex varyingNode reads, and lexical block scopes validate in naga-wasm across WGSL/GLSL and evaluate accurately on CPU.",
    authority: AUTHORITY,
    limits: "Base in [-10, 10], gain in [1, 5].",
  },
  histories: { arbitrary: stageIoArb, runs: RUNS, fixedSeeds: SEEDS },
  model: () => ({ ok: true }),
  driver: (plan, observe) => {
    observe("emitOk", checkVertexAndFragmentEmission());
    observe("scopeOk", checkScopeEvaluation(plan));
  },
  check: (_plan, observations, expected) => verifyStageIoObs(observations, expected.ok),
});
