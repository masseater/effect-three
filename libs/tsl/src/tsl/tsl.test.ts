import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Option, Predicate, String as EffString } from "effect";
import { double, record } from "fast-check";
import { parseGlsl, parseWgsl, validate } from "naga-wasm";
import type { ShaderStage } from "naga-wasm";

import {
  acosNode,
  addNode,
  andNode,
  assignStmt,
  atan2Node,
  atomicAddStmt,
  attributeNode,
  barrierStmt,
  compileGlsl300,
  compileGlslVulkan,
  compileWgsl,
  composeVec2,
  composeVec3,
  composeVec4,
  computeKernel,
  dotNode,
  dpdxNode,
  dpdyNode,
  eqNode,
  evalAst,
  evalProgram,
  exp2Node,
  expNode,
  floatNode,
  fwidthNode,
  gtNode,
  gteNode,
  ifStmt,
  inverseSqrtNode,
  letStmt,
  log2Node,
  loopStmt,
  ltNode,
  lteNode,
  mat3MulVec3,
  mat4MulMat4,
  mat4MulVec4,
  mixNode,
  modNode,
  mulNode,
  neqNode,
  normalizeNode,
  notNode,
  orNode,
  reflectNode,
  refractNode,
  returnStmt,
  shaderProgram,
  signNode,
  stepNode,
  swizzleNode,
  tanhNode,
  uintNode,
  uniformNode,
  varRefNode,
  varyingNode,
  vec3FromVec2,
  vec3Node,
  vec4FromVec3,
  vec4Node,
} from "./index.ts";

/** @hime5 effect-three.test.tsl.zero */
const ZERO = 0;

/** @hime5 effect-three.test.tsl.one */
const ONE = 1;

/** @hime5 effect-three.test.tsl.two */
const TWO = 2;

/** @hime5 effect-three.test.tsl.four */
const FOUR = 4;

/** @hime5 effect-three.test.tsl.half */
const HALF = 0.5;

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

/** @hime5 effect-three.test.tsl.paired-authority */
const PAIRED_AUTHORITY =
  "Paired TSL vertex/fragment shaders validate through naga-wasm for WGSL and Vulkan GLSL 450 and match evalProgram";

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

/** @hime5 effect-three.test.tsl.identity-mat3 */
const IDENTITY_MAT3: readonly number[] = [ONE, ZERO, ZERO, ZERO, ONE, ZERO, ZERO, ZERO, ONE];

const hasAll = (text: string, needles: readonly string[]): boolean => {
  for (const needle of needles) {
    if (!EffString.includes(needle)(text)) {
      return false;
    }
  }
  return true;
};

const validateWithNaga = (wgsl: string, glslVulkan: string, stage: ShaderStage): void => {
  const wgslInfo = validate(parseWgsl(wgsl));
  wgslInfo.free();
  const glslInfo = validate(parseGlsl(glslVulkan, { stage }));
  glslInfo.free();
};

const validateShaderCode = (plan: TslPlan): boolean => {
  const fragProgram = shaderProgram(
    "fragment",
    vec4Node(plan.alpha, ONE - plan.alpha, { zz: ZERO, ww: ONE }),
  );
  const wgsl = compileWgsl(fragProgram);
  validateWithNaga(wgsl, compileGlslVulkan(fragProgram), "fragment");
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
    EffString.includes("@fragment fn main() -> @location(0) vec4<f32> {")(wgsl) &&
    hasAll(kernelWgsl, ["workgroupBarrier();", "atomicAdd(&counters[0u], 1u);"])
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

const buildVertexStmts = (): readonly ReturnType<typeof letStmt>[] => {
  const mvpExpr = mat4MulMat4(uniformNode("mat4", "uViewProj"), uniformNode("mat4", "uModel"));
  const pos4 = vec4FromVec3(attributeNode("vec3", "position"), floatNode(ONE));
  const worldPos = mat4MulVec4(varRefNode("mat4", "mvp"), pos4);
  const nextAcc = addNode(varRefNode("float", "scaleAcc"), floatNode(HALF));
  const normWorld = mat3MulVec3(uniformNode("mat3", "uNormalMat"), attributeNode("vec3", "normal"));
  const uvAttr = attributeNode("vec2", "uv");
  const uvY = mulNode(swizzleNode(uvAttr, "y", "float"), varRefNode("float", "scaleAcc"));
  const nextUv = composeVec2(swizzleNode(uvAttr, "x", "float"), uvY);
  return [
    letStmt("mvp", mvpExpr),
    letStmt("worldPos", worldPos),
    letStmt("scaleAcc", floatNode(ZERO)),
    loopStmt(TWO, "iter", [assignStmt("scaleAcc", nextAcc)]),
    assignStmt("vNormal", normalizeNode(normWorld)),
    assignStmt("vUv", nextUv),
  ];
};

const buildPairedVertexProgram = (): ReturnType<typeof shaderProgram> =>
  shaderProgram("vertex", varRefNode("vec4", "worldPos"), {
    bindings: [
      { name: "uModel", kind: "uniform", type: "mat4", bindingIndex: ZERO },
      { name: "uViewProj", kind: "uniform", type: "mat4", bindingIndex: ONE },
      { name: "uNormalMat", kind: "uniform", type: "mat3", bindingIndex: TWO },
    ],
    attributes: [
      { name: "position", type: "vec3", location: ZERO },
      { name: "normal", type: "vec3", location: ONE },
      { name: "uv", type: "vec2", location: TWO },
    ],
    varyings: [
      { name: "vNormal", type: "vec3", location: ZERO },
      { name: "vUv", type: "vec2", location: ONE },
    ],
    statements: buildVertexStmts(),
  });

const buildFragmentMathStmts = (): readonly ReturnType<typeof letStmt>[] => {
  const vNorm = varyingNode("vec3", "vNormal");
  const angle = atan2Node(swizzleNode(vNorm, "y", "float"), swizzleNode(vNorm, "x", "float"));
  const wrapped = modNode(varRefNode("float", "angle"), floatNode(TWO));
  const invLen = inverseSqrtNode(addNode(dotNode(vNorm, vNorm), floatNode(ONE)));
  const nonNegWrap = gteNode(varRefNode("float", "wrapped"), floatNode(ZERO));
  const nonNegInv = notNode(ltNode(varRefNode("float", "invLen"), floatNode(ZERO)));
  const uvX = swizzleNode(varyingNode("vec2", "vUv"), "x", "float");
  const stepBoost = stepNode(floatNode(HALF), uvX);
  return [
    letStmt("angle", angle),
    letStmt("wrapped", wrapped),
    letStmt("invLen", invLen),
    letStmt("isPos", andNode(nonNegWrap, nonNegInv)),
    letStmt("boost", floatNode(ZERO)),
    ifStmt(
      varRefNode("bool", "isPos"),
      [assignStmt("boost", stepBoost)],
      [assignStmt("boost", floatNode(ZERO))],
    ),
  ];
};

const buildMathValExpr = (): ReturnType<typeof floatNode> => {
  const expSum = addNode(expNode(floatNode(ZERO)), exp2Node(floatNode(ONE)));
  const trigSum = addNode(acosNode(floatNode(HALF)), tanhNode(floatNode(ZERO)));
  const logSign = addNode(log2Node(floatNode(TWO)), signNode(varRefNode("float", "angle")));
  return addNode(expSum, addNode(logSign, trigSum));
};

const buildFragmentExtraStmts = (): readonly ReturnType<typeof letStmt>[] => {
  const vNorm = varyingNode("vec3", "vNormal");
  const upVec = vec3Node(ZERO, ONE, ZERO);
  const wrappedVar = varRefNode("float", "wrapped");
  const deriv = addNode(
    dpdxNode(wrappedVar),
    addNode(dpdyNode(wrappedVar), fwidthNode(wrappedVar)),
  );
  const bounceY = addNode(
    swizzleNode(varRefNode("vec3", "refVec"), "y", "float"),
    swizzleNode(varRefNode("vec3", "refrVec"), "y", "float"),
  );
  const rgbXy = composeVec2(wrappedVar, varRefNode("float", "invLen"));
  const rgbZ = addNode(
    addNode(varRefNode("float", "boost"), varRefNode("float", "deriv")),
    bounceY,
  );
  return [
    letStmt("refVec", reflectNode(vNorm, upVec)),
    letStmt("refrVec", refractNode(vNorm, upVec, floatNode(HALF))),
    letStmt("mathVal", buildMathValExpr()),
    letStmt("deriv", deriv),
    letStmt("rgb", vec3FromVec2(rgbXy, rgbZ)),
  ];
};

const buildPairedFragmentProgram = (): ReturnType<typeof shaderProgram> => {
  const rgb = varRefNode("vec3", "rgb");
  const output = composeVec4(swizzleNode(rgb, "x", "float"), swizzleNode(rgb, "y", "float"), {
    zz: swizzleNode(rgb, "z", "float"),
    ww: varRefNode("float", "mathVal"),
  });
  return shaderProgram("fragment", output, {
    varyings: [
      { name: "vNormal", type: "vec3", location: ZERO },
      { name: "vUv", type: "vec2", location: ONE },
    ],
    statements: [...buildFragmentMathStmts(), ...buildFragmentExtraStmts()],
  });
};

const buildEarlyReturnProgram = (): ReturnType<typeof shaderProgram> => {
  const eqPair = andNode(
    eqNode(floatNode(ONE), floatNode(ONE)),
    neqNode(floatNode(ONE), floatNode(TWO)),
  );
  const cmpPair = andNode(
    lteNode(floatNode(ONE), floatNode(TWO)),
    gtNode(floatNode(TWO), floatNode(ONE)),
  );
  const rgb = composeVec3(floatNode(ONE), floatNode(HALF), floatNode(ZERO));
  const retVal = vec4FromVec3(rgb, floatNode(ONE));
  return shaderProgram("fragment", vec4Node(ZERO, ZERO, { zz: ZERO, ww: ONE }), {
    statements: [
      letStmt("early", orNode(eqPair, cmpPair)),
      ifStmt(varRefNode("bool", "early"), [returnStmt(retVal)]),
    ],
  });
};

const checkVertexDialectText = (wgsl: string, glsl300: string, glslVulkan: string): boolean =>
  hasAll(wgsl, [
    "struct VertexInput",
    "struct VertexOutput",
    "out_vert.vNormal =",
    "out_vert.position =",
  ]) &&
  hasAll(glsl300, ["layout(location = 0) in vec3 position;", "\nout vec3 vNormal;"]) &&
  EffString.includes("layout(location = 0) out vec3 vNormal;")(glslVulkan);

const checkFragmentDialectText = (wgsl: string, glsl300: string, glslVulkan: string): boolean =>
  hasAll(wgsl, [
    "@fragment fn main(@location(0) vNormal: vec3<f32>, @location(1) vUv: vec2<f32>)",
    "atan2(",
    "inverseSqrt(",
    "dpdx(",
  ]) &&
  EffString.includes("\nin vec3 vNormal;")(glsl300) &&
  hasAll(glslVulkan, ["layout(location = 0) in vec3 vNormal;", "atan(", "inversesqrt(", "dFdx("]);

const translationMat4 = (tx: number, ty: number, tz: number): readonly number[] => {
  const out: number[] = [];
  for (let idx = ZERO; idx < FOUR * FOUR - FOUR; idx += ONE) {
    out.push(Number(idx % (FOUR + ONE) === ZERO));
  }
  out.push(tx, ty, tz, ONE);
  return out;
};

const maxVecDiff = (actual: readonly number[], expected: readonly number[]): number => {
  let maxGap = ZERO;
  for (let idx = ZERO; idx < expected.length; idx += ONE) {
    maxGap = Math.max(maxGap, Math.abs((actual[idx] ?? ZERO) - (expected[idx] ?? ZERO)));
  }
  return maxGap;
};

const expectedFragValues = (plan: TslPlan): readonly number[] => {
  const nx = ONE;
  const ny = -HALF;
  const angle = Math.atan2(ny, nx);
  const wrapped = angle - TWO * Math.floor(angle / TWO);
  const invLen = ONE / Math.sqrt(nx * nx + ny * ny + ONE);
  const boost = Number(plan.alpha >= HALF);
  const refrY = HALF * ny - (HALF * ny + Math.sqrt(ONE - HALF * HALF * (ONE - ny * ny)));
  const mathVal =
    Math.exp(ZERO) +
    TWO ** ONE +
    Math.log2(TWO) +
    Math.sign(angle) +
    Math.acos(HALF) +
    Math.tanh(ZERO);
  return [wrapped, invLen, boost + -ny + refrY, mathVal];
};

const validatePairedDialectOutputs = (
  vertProg: ReturnType<typeof shaderProgram>,
  fragProg: ReturnType<typeof shaderProgram>,
): boolean => {
  const vertWgsl = compileWgsl(vertProg);
  const vertVulkan = compileGlslVulkan(vertProg);
  const fragWgsl = compileWgsl(fragProg);
  const fragVulkan = compileGlslVulkan(fragProg);
  validateWithNaga(vertWgsl, vertVulkan, "vertex");
  validateWithNaga(fragWgsl, fragVulkan, "fragment");
  return (
    checkVertexDialectText(vertWgsl, compileGlsl300(vertProg), vertVulkan) &&
    checkFragmentDialectText(fragWgsl, compileGlsl300(fragProg), fragVulkan)
  );
};

const runPairedShadersCheck = (
  plan: TslPlan,
): Readonly<{ evalDelta: number; shadersValid: boolean }> => {
  const vertProg = buildPairedVertexProgram();
  const fragProg = buildPairedFragmentProgram();
  const earlyProg = buildEarlyReturnProgram();
  validateWithNaga(compileWgsl(earlyProg), compileGlslVulkan(earlyProg), "fragment");
  const vertOut = evalProgram(vertProg, {
    uniforms: {
      uModel: translationMat4(plan.scalar, ZERO, ONE),
      uViewProj: translationMat4(ZERO, ZERO, ZERO),
      uNormalMat: IDENTITY_MAT3,
    },
    attributes: {
      position: [plan.ax, plan.ay, plan.az],
      normal: [ZERO, ONE, ZERO],
      uv: [plan.alpha, ONE],
    },
  });
  const fragOut = evalProgram(fragProg, {
    varyings: { vNormal: [ONE, -HALF, ZERO], vUv: [plan.alpha, ONE] },
  });
  const earlyOut = evalProgram(earlyProg);
  const delta = Math.max(
    maxVecDiff(vertOut, [plan.ax + plan.scalar, plan.ay, plan.az + ONE, ONE]),
    maxVecDiff(fragOut, expectedFragValues(plan)),
    maxVecDiff(earlyOut, [ONE, HALF, ZERO, ONE]),
  );
  return {
    evalDelta: delta,
    shadersValid: validatePairedDialectOutputs(vertProg, fragProg) && earlyOut.length === FOUR,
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

const checkTslObservations = (
  observations: readonly Observation[],
  expectedValid: boolean,
): Verdict => {
  for (const key of ["evalOk", "shadersValid"]) {
    const val = readTslObs(observations, key);
    if (!Predicate.isBoolean(val) || val !== expectedValid) {
      return Option.fromUndefinedOr(differs(key, key, val, true)).pipe(
        Option.getOrElse(() => pass),
      );
    }
  }
  return pass;
};

/** @hime5 effect-three.test.tsl.histories */
const TSL_HISTORIES = { arbitrary: tslPlanArb, runs: RUNS, fixedSeeds: FIXED_SEEDS };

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
  histories: TSL_HISTORIES,
  model: () => ({ maxDelta: TOL, shadersValid: true }),
  driver: (plan, observe) => {
    const res = runTslParity(plan);
    observe("evalOk", res.evalDelta <= TOL);
    observe("shadersValid", res.shadersValid);
  },
  check: (_plan, observations, expected) =>
    checkTslObservations(observations, expected.shadersValid),
});

oracleProperty({
  id: "effect-three.tsl.paired-vertex-fragment-and-program-eval",
  owns: [
    "src/tsl/eval.ts#evalProgram",
    "src/tsl/wgsl.ts#compileWgsl",
    "src/tsl/glsl.ts#compileGlslVulkan",
    "src/tsl/glsl.ts#compileGlsl300",
  ],
  law: {
    statement:
      "Paired TSL vertex and fragment shaders with stage IO, matrix ops, and math builtins validate in naga-wasm and match evalProgram.",
    authority: PAIRED_AUTHORITY,
    limits: "Coordinates in [-20, 20], alpha in [0, 1].",
  },
  histories: TSL_HISTORIES,
  model: () => ({ maxDelta: TOL, shadersValid: true }),
  driver: (plan, observe) => {
    const res = runPairedShadersCheck(plan);
    observe("evalOk", res.evalDelta <= TOL);
    observe("shadersValid", res.shadersValid);
  },
  check: (_plan, observations, expected) =>
    checkTslObservations(observations, expected.shadersValid),
});
