import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Number as EffNumber, Option, Predicate, String as EffString } from "effect";
import { double, integer, record } from "fast-check";
import { parseGlsl, parseWgsl, validate } from "naga-wasm";
import type { ShaderStage } from "naga-wasm";

import {
  compileGlsl300,
  compileGlslVulkan,
  compileWgsl,
  evalAst,
  evalProgram,
  shaderProgram,
  tslAbs,
  tslAdd,
  tslBool,
  tslBreak,
  tslClamp,
  tslDfgLut,
  tslDistance,
  tslDot,
  tslFloat,
  tslFn,
  tslHash,
  tslIf,
  tslInt,
  tslInterleavedGradientNoise,
  tslIVec2,
  tslLoop,
  tslLuminance,
  tslMat3,
  tslMat4,
  tslMax,
  tslMin,
  tslMix,
  tslOnObjectUpdate,
  tslPackNormalToRGB,
  tslPi,
  tslSmoothstep,
  tslStep,
  tslUInt,
  tslUnpackRGBToNormal,
  tslVec2,
  tslVec3,
  tslVec4,
} from "./index.ts";

/** @hime5 effect-three.test.fluent.zero */
const ZERO = 0;

/** @hime5 effect-three.test.fluent.one */
const ONE = 1;

/** @hime5 effect-three.test.fluent.two */
const TWO = 2;

/** @hime5 effect-three.test.fluent.three */
const THREE = 3;

/** @hime5 effect-three.test.fluent.four */
const FOUR = 4;

/** @hime5 effect-three.test.fluent.five */
const FIVE = 5;

/** @hime5 effect-three.test.fluent.six */
const SIX = 6;

/** @hime5 effect-three.test.fluent.seven */
const SEVEN = 7;

/** @hime5 effect-three.test.fluent.half */
const HALF = 0.5;

/** @hime5 effect-three.test.fluent.edge-low */
const EDGE_LOW = 0.15;

/** @hime5 effect-three.test.fluent.seed-max */
const SEED_MAX = 1000;

/** @hime5 effect-three.test.fluent.runs */
const RUNS = 100;

/** @hime5 effect-three.test.fluent.tol */
const TOL = 1e-4;

/** @hime5 effect-three.test.fluent.seeds */
const SEEDS: readonly [number] = [ONE];

/** @hime5 effect-three.test.fluent.authority */
const AUTHORITY =
  "Fluent TSL graphs, descending smoothstep, scalar-vector splats, integer mod, bitwise ops, dynamic mat3, and scoped Fn/If/Loop/Break validate in naga-wasm and match CPU evaluation.";

/** @hime5 effect-three.test.fluent.plan */
interface FluentPlan {
  readonly val: number;
  readonly scalar: number;
  readonly intVal: number;
  readonly seed: number;
}

/** @hime5 effect-three.test.fluent.arb */
const fluentPlanArb = record({
  val: double({ min: ZERO, max: ONE, noNaN: true }),
  scalar: double({ min: EDGE_LOW, max: FOUR, noNaN: true }),
  intVal: integer({ min: -SEVEN, max: SEVEN }),
  seed: integer({ min: ZERO, max: SEED_MAX }),
});

const validateBoth = (wgsl: string, glslVulkan: string, stage: ShaderStage): void => {
  const wgslInfo = validate(parseWgsl(wgsl));
  wgslInfo.free();
  const glslInfo = validate(parseGlsl(glslVulkan, { stage }));
  glslInfo.free();
};

const expectedDescendingSmoothstep = (val: number): number => {
  const raw = (val - ONE) / (EDGE_LOW - ONE);
  const clamped = EffNumber.clamp(raw, { minimum: ZERO, maximum: ONE });
  return clamped * clamped * (THREE - TWO * clamped);
};

const expectedEuclideanMod = (num: number, den: number): number =>
  num - den * Math.floor(num / den);

const nearVal = (actual: number | undefined, expected: number): boolean =>
  Math.abs((actual ?? ZERO) - expected) <= TOL;

const checkSwizzles = (plan: FluentPlan): boolean => {
  const vec4Val = tslVec4(plan.val, plan.scalar, TWO, THREE);
  const okZ = nearVal(evalAst(vec4Val.zz.ast)[ZERO], TWO);
  const okW = nearVal(evalAst(vec4Val.ww.ast)[ZERO], THREE);
  const okAlpha = nearVal(evalAst(vec4Val.alpha.ast)[ZERO], THREE);
  const okXyww = nearVal(evalAst(vec4Val.xyww.ast)[TWO], THREE);
  const okYzx = nearVal(evalAst(vec4Val.yzx.ast)[ZERO], plan.scalar);
  const okZyx = nearVal(evalAst(vec4Val.swizzle("zyx").ast)[ZERO], TWO);
  return okZ && okW && okAlpha && okXyww && okYzx && okZyx;
};

const checkNormalAndLuma = (): boolean => {
  const packed = tslPackNormalToRGB(tslVec3(ZERO, ONE, -ONE));
  const unpacked = evalAst(tslUnpackRGBToNormal(packed).ast);
  const luma = evalAst(tslLuminance(tslVec3(ONE, ONE, ONE)).ast);
  const piVal = evalAst(tslPi().ast)[ZERO];
  return nearVal(unpacked[TWO], -ONE) && nearVal(luma[ZERO], ONE) && nearVal(piVal, Math.PI);
};

const checkNoiseHashDfg = (plan: FluentPlan): boolean => {
  const ign =
    evalAst(tslInterleavedGradientNoise(tslVec2(plan.val, plan.scalar)).ast)[ZERO] ?? -ONE;
  const hashVal = evalAst(tslHash(tslUInt(plan.seed)).ast)[ZERO] ?? -ONE;
  const dfgVal = evalAst(tslDfgLut({ roughness: HALF, dotNV: Math.max(EDGE_LOW, plan.val) }).ast);
  const dfgOk = (dfgVal[ZERO] ?? -ONE) >= ZERO && (dfgVal[ONE] ?? -ONE) >= ZERO;
  return ign >= ZERO && hashVal >= ZERO && hashVal < ONE && dfgOk;
};

const checkHelpers = (plan: FluentPlan): boolean => checkNormalAndLuma() && checkNoiseHashDfg(plan);

const buildSplatAndMatrixTerms = (plan: FluentPlan): ReturnType<typeof tslAdd> => {
  const base = tslVec3(plan.val, plan.scalar, HALF);
  const splatted = base
    .add(ONE)
    .sub(HALF)
    .min(FOUR)
    .max(ZERO)
    .clamp(ZERO, THREE)
    .step(HALF)
    .oneMinus()
    .add(tslVec3(ONE, TWO, THREE).reciprocal());
  const matCols = tslMat3(
    tslVec3(ONE, ZERO, ZERO),
    tslVec3(ZERO, TWO, ZERO),
    tslVec3(ZERO, ZERO, THREE),
  );
  const dir = tslMat4().transformDirection(tslVec3(ZERO, THREE, FOUR));
  const dist = tslDistance(tslVec3(ZERO, ZERO, ZERO), tslVec3(THREE, FOUR, ZERO));
  return tslAdd(
    tslFloat(tslSmoothstep(ONE, EDGE_LOW, plan.val)),
    tslDot(splatted, matCols.element(ONE)),
    tslSmoothstep(ONE, EDGE_LOW, base).x,
    dir.y,
    dist,
  );
};

const buildBitwiseAndHelperTerms = (plan: FluentPlan): ReturnType<typeof tslAdd> => {
  const intMod = tslInt(plan.intVal).mod(FOUR);
  const ivecMod = tslIVec2(plan.intVal, FIVE).mod(THREE);
  const bitOp = tslInt(SEVEN).shiftRight(ONE).bitAnd(ONE).bitXor(ONE);
  const hashed = tslHash(tslUInt(plan.seed));
  const dfg = tslDfgLut({ roughness: HALF, dotNV: HALF });
  return tslAdd(tslFloat(intMod), tslFloat(ivecMod.x), tslFloat(bitOp), hashed, dfg.x);
};

const buildFluentGraphProgram = (plan: FluentPlan): ReturnType<typeof shaderProgram> => {
  const total = tslAdd(buildSplatAndMatrixTerms(plan), buildBitwiseAndHelperTerms(plan));
  const bounded = tslMin(tslMax(total, ZERO), SEVEN);
  const redChan = tslClamp(bounded, ZERO, SEVEN);
  const out = tslVec4(
    redChan,
    tslMix(ZERO, ONE, HALF),
    tslAbs(tslFloat(-HALF)),
    tslStep(HALF, ONE),
  );
  return shaderProgram("fragment", out);
};

const checkFluentEvalParity = (plan: FluentPlan): boolean => {
  const descEval = evalAst(tslSmoothstep(ONE, EDGE_LOW, plan.val).ast)[ZERO];
  const intModEval = evalAst(tslInt(plan.intVal).mod(FOUR).ast)[ZERO];
  const ivecModEval = evalAst(tslIVec2(plan.intVal, FIVE).mod(THREE).ast)[ZERO];
  const bitEval = evalAst(tslInt(SEVEN).shiftRight(ONE).bitAnd(ONE).bitXor(ONE).ast)[ZERO];
  const splatEval = evalAst(tslVec3(ONE, TWO, THREE).add(HALF).min(TWO).ast);
  const mat3Expr = tslMat3(
    tslVec3(ONE, ZERO, ZERO),
    tslVec3(ZERO, TWO, ZERO),
    tslVec3(ZERO, ZERO, THREE),
  );
  const matColEval = evalAst(mat3Expr.element(ONE).ast)[ONE];
  const dirEval = evalAst(tslMat4().transformDirection(tslVec3(ZERO, THREE, FOUR)).ast)[ONE];
  return (
    nearVal(descEval, expectedDescendingSmoothstep(plan.val)) &&
    nearVal(intModEval, expectedEuclideanMod(plan.intVal, FOUR)) &&
    nearVal(ivecModEval, expectedEuclideanMod(plan.intVal, THREE)) &&
    bitEval === ZERO &&
    nearVal(splatEval[ZERO], ONE + HALF) &&
    nearVal(splatEval[ONE], TWO) &&
    nearVal(matColEval, TWO) &&
    nearVal(dirEval, THREE / FIVE)
  );
};

const checkFluentMathAndCompile = (plan: FluentPlan): boolean => {
  const prog = buildFluentGraphProgram(plan);
  const wgsl = compileWgsl(prog);
  const glslVulkan = compileGlslVulkan(prog);
  const glsl300 = compileGlsl300(prog);
  validateBoth(wgsl, glslVulkan, "fragment");
  const syntaxOk =
    EffString.includes("u32(1i)")(wgsl) &&
    EffString.includes("mat3x3<f32>")(wgsl) &&
    EffString.includes("#version 300 es")(glsl300) &&
    !EffString.includes("smoothstep(")(wgsl);
  return syntaxOk && checkFluentEvalParity(plan);
};

const buildScopedProgram = (
  limit: number,
): Readonly<{ prog: ReturnType<typeof shaderProgram>; updates: number }> => {
  let updateCount = ZERO;
  const body = tslFn((ctx) => {
    tslOnObjectUpdate(() => {
      updateCount += ONE;
    });
    const acc = tslFloat(ZERO).toVar("acc");
    const scale = tslFloat(ONE).toConst("scale");
    const guard = tslBool(ctx.renderer.coordinateSystem === "webgpu").toStack("isGpu");
    tslLoop({ start: tslInt(ZERO), end: tslInt(SIX), name: "stepIdx" }, ({ index }) => {
      tslIf(index.greaterThanEqual(tslInt(limit)), () => {
        tslBreak();
      })
        .ElseIf(index.equal(tslInt(ZERO)), () => {
          acc.addAssign(scale);
        })
        .Else(() => {
          acc.addAssign(tslFloat(index));
        });
    });
    tslIf(guard, () => {
      acc.mulAssign(TWO);
    }).Else(() => {
      acc.subAssign(ONE);
    });
    return acc;
  })();
  for (const handler of body.onObjectUpdates ?? []) {
    handler({ object: {}, frameId: ONE });
  }
  const prog = shaderProgram("fragment", tslVec4(body, ZERO, ZERO, ONE), {
    statements: body.statements ?? [],
  });
  return { prog, updates: updateCount };
};

const expectedScopedSum = (limit: number): number => {
  let acc = ZERO;
  for (let iter = ZERO; iter < SIX; iter += ONE) {
    if (iter >= limit) {
      break;
    }
    let delta = iter;
    if (iter === ZERO) {
      delta = ONE;
    }
    acc += delta;
  }
  return acc * TWO;
};

const checkScopedBuilder = (plan: FluentPlan): boolean => {
  const limit = EffNumber.clamp((Math.abs(plan.intVal) % FIVE) + ONE, {
    minimum: ONE,
    maximum: FIVE,
  });
  const { prog, updates } = buildScopedProgram(limit);
  const wgsl = compileWgsl(prog);
  const glslVulkan = compileGlslVulkan(prog);
  validateBoth(wgsl, glslVulkan, "fragment");
  const evaluated = evalProgram(prog);
  return (
    updates === ONE &&
    nearVal(evaluated[ZERO], expectedScopedSum(limit)) &&
    EffString.includes("break;")(wgsl) &&
    EffString.includes("break;")(glslVulkan) &&
    EffString.includes("var acc = 0.0;")(wgsl) &&
    EffString.includes("let scale = 1.0;")(wgsl)
  );
};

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
  id: "effect-three.tsl.fluent-graphs-and-scoped-control-flow",
  owns: [
    "src/tsl/fluent.ts#tslExpr",
    "src/tsl/constructors.ts#tslMat3",
    "src/tsl/scope.ts#tslFn",
    "src/tsl/builtins.ts#tslHash",
    "src/tsl/builtins.ts#tslDfgLut",
  ],
  law: {
    statement:
      "Fluent TSL graphs, descending smoothstep, scalar-vector splats, integer mod, bitwise ops, dynamic mat3, helpers, and scoped Fn/If/Loop/Break validate in naga-wasm and match CPU evaluation.",
    authority: AUTHORITY,
    limits: "val in [0, 1], scalar in [0.15, 4], intVal in [-7, 7], seed in [0, 1000].",
  },
  histories: { arbitrary: fluentPlanArb, runs: RUNS, fixedSeeds: SEEDS },
  model: () => ({ ok: true }),
  driver: (plan, observe) => {
    observe("swizzles", checkSwizzles(plan));
    observe("helpers", checkHelpers(plan));
    observe("fluentMathAndCompile", checkFluentMathAndCompile(plan));
    observe("scopedBuilder", checkScopedBuilder(plan));
  },
  check: (_plan, observations, expected) => checkObs(observations, expected.ok),
});
