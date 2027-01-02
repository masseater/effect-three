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
  tslIVec2,
  tslIf,
  tslInt,
  tslInterleavedGradientNoise,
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

/** @hime5 effect-three.test.fluent.nothing */
const NOTHING = 0;

/** @hime5 effect-three.test.fluent.sample-table */
const SAMPLE = { half: 0.5, n2: 2, n3: 3, n4: 4, n5: 5, n6: 6, n7: 7 } as const;

/** @hime5 effect-three.test.fluent.smooth-slope */
const SMOOTH_SLOPE = 3;

/** @hime5 effect-three.test.fluent.step */
const STEP = 1;

/** @hime5 effect-three.test.fluent.twice */
const TWICE = 2;

/** @hime5 effect-three.test.fluent.whole */
const WHOLE = 1;

/** @hime5 effect-three.test.fluent.x-offset */
const X_OFFSET = 0;

/** @hime5 effect-three.test.fluent.y-offset */
const Y_OFFSET = 1;

/** @hime5 effect-three.test.fluent.z-offset */
const Z_OFFSET = 2;

/** @hime5 effect-three.test.fluent.edge-low */
const EDGE_LOW = 0.15;

/** @hime5 effect-three.test.fluent.seed-max */
const SEED_MAX = 1000;

/** @hime5 effect-three.test.fluent.runs */
const RUNS = 100;

/** @hime5 effect-three.test.fluent.tol */
const TOL = 1e-4;

/** @hime5 effect-three.test.fluent.seeds */
const SEEDS: readonly [number] = [WHOLE];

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
  val: double({ min: 0, max: 1, noNaN: true }),
  scalar: double({ min: EDGE_LOW, max: 4, noNaN: true }),
  intVal: integer({ min: -SAMPLE.n7, max: 7 }),
  seed: integer({ min: 0, max: SEED_MAX }),
});

const validateBoth = (wgsl: string, glslVulkan: string, stage: ShaderStage): void => {
  const wgslInfo = validate(parseWgsl(wgsl));
  wgslInfo.free();
  const glslInfo = validate(parseGlsl(glslVulkan, { stage }));
  glslInfo.free();
};

const expectedDescendingSmoothstep = (val: number): number => {
  const raw = (val - STEP) / (EDGE_LOW - STEP);
  const clamped = EffNumber.clamp(raw, { minimum: 0, maximum: 1 });
  return clamped * clamped * (SMOOTH_SLOPE - TWICE * clamped);
};

const expectedEuclideanMod = (num: number, den: number): number =>
  num - den * Math.floor(num / den);

const nearVal = (actual: number | undefined, expected: number): boolean =>
  Math.abs((actual ?? NOTHING) - expected) <= TOL;

const checkSwizzles = (plan: FluentPlan): boolean => {
  const vec4Val = tslVec4(plan.val, plan.scalar, SAMPLE.n2, SAMPLE.n3);
  const okZ = nearVal(evalAst(vec4Val.zz.ast)[X_OFFSET], SAMPLE.n2);
  const okW = nearVal(evalAst(vec4Val.ww.ast)[X_OFFSET], SAMPLE.n3);
  const okAlpha = nearVal(evalAst(vec4Val.alpha.ast)[X_OFFSET], SAMPLE.n3);
  const okXyww = nearVal(evalAst(vec4Val.xyww.ast)[Z_OFFSET], SAMPLE.n3);
  const okYzx = nearVal(evalAst(vec4Val.yzx.ast)[X_OFFSET], plan.scalar);
  const okZyx = nearVal(evalAst(vec4Val.swizzle("zyx").ast)[X_OFFSET], SAMPLE.n2);
  return okZ && okW && okAlpha && okXyww && okYzx && okZyx;
};

const checkNormalAndLuma = (): boolean => {
  const packed = tslPackNormalToRGB(tslVec3(NOTHING, WHOLE, -WHOLE));
  const unpacked = evalAst(tslUnpackRGBToNormal(packed).ast);
  const luma = evalAst(tslLuminance(tslVec3(WHOLE, WHOLE, WHOLE)).ast);
  const piVal = evalAst(tslPi().ast)[X_OFFSET];
  return (
    nearVal(unpacked[Z_OFFSET], -WHOLE) && nearVal(luma[X_OFFSET], WHOLE) && nearVal(piVal, Math.PI)
  );
};

const checkNoiseHashDfg = (plan: FluentPlan): boolean => {
  const ign =
    evalAst(tslInterleavedGradientNoise(tslVec2(plan.val, plan.scalar)).ast)[X_OFFSET] ?? -WHOLE;
  const hashVal = evalAst(tslHash(tslUInt(plan.seed)).ast)[X_OFFSET] ?? -WHOLE;
  const dfgVal = evalAst(tslDfgLut({ roughness: 0.5, dotNV: Math.max(EDGE_LOW, plan.val) }).ast);
  const dfgOk = (dfgVal[X_OFFSET] ?? -WHOLE) >= NOTHING && (dfgVal[Y_OFFSET] ?? -WHOLE) >= NOTHING;
  return ign >= NOTHING && hashVal >= NOTHING && hashVal < WHOLE && dfgOk;
};

const checkHelpers = (plan: FluentPlan): boolean => checkNormalAndLuma() && checkNoiseHashDfg(plan);

const buildSplatAndMatrixTerms = (plan: FluentPlan): ReturnType<typeof tslAdd> => {
  const base = tslVec3(plan.val, plan.scalar, SAMPLE.half);
  const splatted = base
    .add(WHOLE)
    .sub(SAMPLE.half)
    .min(SAMPLE.n4)
    .max(NOTHING)
    .clamp(NOTHING, SAMPLE.n3)
    .step(SAMPLE.half)
    .oneMinus()
    .add(tslVec3(WHOLE, SAMPLE.n2, SAMPLE.n3).reciprocal());
  const matCols = tslMat3(
    tslVec3(WHOLE, NOTHING, NOTHING),
    tslVec3(NOTHING, SAMPLE.n2, NOTHING),
    tslVec3(NOTHING, NOTHING, SAMPLE.n3),
  );
  const dir = tslMat4().transformDirection(tslVec3(NOTHING, SAMPLE.n3, SAMPLE.n4));
  const dist = tslDistance(
    tslVec3(NOTHING, NOTHING, NOTHING),
    tslVec3(SAMPLE.n3, SAMPLE.n4, NOTHING),
  );
  return tslAdd(
    tslFloat(tslSmoothstep(WHOLE, EDGE_LOW, plan.val)),
    tslDot(splatted, matCols.element(Y_OFFSET)),
    tslSmoothstep(WHOLE, EDGE_LOW, base).x,
    dir.y,
    dist,
  );
};

const buildBitwiseAndHelperTerms = (plan: FluentPlan): ReturnType<typeof tslAdd> => {
  const intMod = tslInt(plan.intVal).mod(SAMPLE.n4);
  const ivecMod = tslIVec2(plan.intVal, SAMPLE.n5).mod(SAMPLE.n3);
  const bitOp = tslInt(SAMPLE.n7).shiftRight(WHOLE).bitAnd(WHOLE).bitXor(WHOLE);
  const hashed = tslHash(tslUInt(plan.seed));
  const dfg = tslDfgLut({ roughness: 0.5, dotNV: 0.5 });
  return tslAdd(tslFloat(intMod), tslFloat(ivecMod.x), tslFloat(bitOp), hashed, dfg.x);
};

const buildFluentGraphProgram = (plan: FluentPlan): ReturnType<typeof shaderProgram> => {
  const total = tslAdd(buildSplatAndMatrixTerms(plan), buildBitwiseAndHelperTerms(plan));
  const bounded = tslMin(tslMax(total, NOTHING), SAMPLE.n7);
  const redChan = tslClamp(bounded, NOTHING, SAMPLE.n7);
  const out = tslVec4(
    redChan,
    tslMix(NOTHING, WHOLE, SAMPLE.half),
    tslAbs(tslFloat(-SAMPLE.half)),
    tslStep(SAMPLE.half, WHOLE),
  );
  return shaderProgram("fragment", out);
};

const checkFluentEvalParity = (plan: FluentPlan): boolean => {
  const descEval = evalAst(tslSmoothstep(WHOLE, EDGE_LOW, plan.val).ast)[X_OFFSET];
  const intModEval = evalAst(tslInt(plan.intVal).mod(SAMPLE.n4).ast)[X_OFFSET];
  const ivecModEval = evalAst(tslIVec2(plan.intVal, SAMPLE.n5).mod(SAMPLE.n3).ast)[X_OFFSET];
  const bitEval = evalAst(tslInt(SAMPLE.n7).shiftRight(WHOLE).bitAnd(WHOLE).bitXor(WHOLE).ast)[
    X_OFFSET
  ];
  const splatEval = evalAst(
    tslVec3(WHOLE, SAMPLE.n2, SAMPLE.n3).add(SAMPLE.half).min(SAMPLE.n2).ast,
  );
  const mat3Expr = tslMat3(
    tslVec3(WHOLE, NOTHING, NOTHING),
    tslVec3(NOTHING, SAMPLE.n2, NOTHING),
    tslVec3(NOTHING, NOTHING, SAMPLE.n3),
  );
  const matColEval = evalAst(mat3Expr.element(Y_OFFSET).ast)[Y_OFFSET];
  const dirEval = evalAst(tslMat4().transformDirection(tslVec3(NOTHING, SAMPLE.n3, SAMPLE.n4)).ast)[
    Y_OFFSET
  ];
  return (
    nearVal(descEval, expectedDescendingSmoothstep(plan.val)) &&
    nearVal(intModEval, expectedEuclideanMod(plan.intVal, SAMPLE.n4)) &&
    nearVal(ivecModEval, expectedEuclideanMod(plan.intVal, SAMPLE.n3)) &&
    bitEval === NOTHING &&
    nearVal(splatEval[X_OFFSET], WHOLE + SAMPLE.half) &&
    nearVal(splatEval[Y_OFFSET], SAMPLE.n2) &&
    nearVal(matColEval, SAMPLE.n2) &&
    nearVal(dirEval, SAMPLE.n3 / SAMPLE.n5)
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
  let updateCount = 0;
  const body = tslFn((ctx) => {
    tslOnObjectUpdate(() => {
      updateCount += STEP;
    });
    const acc = tslFloat(NOTHING).toVar("acc");
    const scale = tslFloat(WHOLE).toConst("scale");
    const guard = tslBool(ctx.renderer.coordinateSystem === "webgpu").toStack("isGpu");
    tslLoop({ start: tslInt(NOTHING), end: tslInt(SAMPLE.n6), name: "stepIdx" }, ({ index }) => {
      tslIf(index.greaterThanEqual(tslInt(limit)), () => {
        tslBreak();
      })
        .ElseIf(index.equal(tslInt(NOTHING)), () => {
          acc.addAssign(scale);
        })
        .Else(() => {
          acc.addAssign(tslFloat(index));
        });
    });
    tslIf(guard, () => {
      acc.mulAssign(SAMPLE.n2);
    }).Else(() => {
      acc.subAssign(WHOLE);
    });
    return acc;
  })();
  for (const handler of body.onObjectUpdates ?? []) {
    handler({ object: {}, frameId: 1 });
  }
  const prog = shaderProgram("fragment", tslVec4(body, NOTHING, NOTHING, WHOLE), {
    statements: body.statements ?? [],
  });
  return { prog, updates: updateCount };
};

const expectedScopedSum = (limit: number): number => {
  let acc = 0;
  for (let iter = 0; iter < SAMPLE.n6; iter += STEP) {
    if (iter >= limit) {
      break;
    }
    let delta = iter;
    if (iter === NOTHING) {
      delta = WHOLE;
    }
    acc += delta;
  }
  return acc * TWICE;
};

const checkScopedBuilder = (plan: FluentPlan): boolean => {
  const limit = EffNumber.clamp((Math.abs(plan.intVal) % SAMPLE.n5) + WHOLE, {
    minimum: 1,
    maximum: 5,
  });
  const { prog, updates } = buildScopedProgram(limit);
  const wgsl = compileWgsl(prog);
  const glslVulkan = compileGlslVulkan(prog);
  validateBoth(wgsl, glslVulkan, "fragment");
  const evaluated = evalProgram(prog);
  return (
    updates === WHOLE &&
    nearVal(evaluated[X_OFFSET], expectedScopedSum(limit)) &&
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
    "src/tsl/fluent/fluent.ts#tslExpr",
    "src/tsl/constructors.ts#tslMat3",
    "src/tsl/scope.ts#tslFn",
    "src/tsl/resources/builtins.ts#tslHash",
    "src/tsl/resources/builtins.ts#tslDfgLut",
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
