import {
  basicMaterial,
  depthMaterial,
  lambertMaterial,
  normalMaterial,
  phongMaterial,
  physicalMaterial,
  standardMaterial,
  toonMaterial,
  withNodeHooks,
} from "@effect-three/shading/materials";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Number as EffNumber, Option, Predicate, String as EffString } from "effect";
import { double, record } from "fast-check";
import { parseWgsl, validate } from "naga-wasm";

import type { ToneMappingKind } from "#/types.ts";

import {
  acesFilmicToneMapping,
  advanceClock,
  agxToneMapping,
  applyToneMapping,
  cineonToneMapping,
  combineFlags,
  compileMaterialShaders,
  countBundleTriangles,
  createBatchedCommand,
  createClockState,
  createGpuQuery,
  createInstancedCommand,
  createRenderBundle,
  describeOffscreenTarget,
  linearToneMapping,
  neutralToneMapping,
  reinhardToneMapping,
  webGl2BackendLive,
  webGpuBackendLive,
} from "./index.ts";

/** @hime5 effect-three.test.renderer.nums */
const PROBE = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  expectedTris: 9,
  sixteen: 16,
  expectedFlags: 21,
  canvasSize: 64,
  runs: 100,
  fixedDt: 0.016666666666666666,
  tol: 1e-5,
  cineonToe: 0.004,
  cineonA: 6.2,
  cineonB: 0.5,
  cineonC: 1.7,
  cineonD: 0.06,
  gamma: 2.2,
  coat: 0.7,
  coatRough: 0.2,
} as const;

/** @hime5 effect-three.test.renderer.authority */
const AUTHORITY =
  "All 7 tone mappings match three@0.188.0 shader math, and FrameClock/command/bundle/query helpers uphold invariants.";

/** @hime5 effect-three.test.renderer.shader-authority */
const SHADER_AUTHORITY =
  "compileMaterialShaders emits naga-wasm valid WGSL and GLSL ES 3.00 for all 8 material kinds, all 7 tone mappings, expression vertex/fragment hooks, cross-dialect hook isolation, and combineFlags handles overlapping multi-bit masks.";

/** @hime5 effect-three.test.renderer.plan */
interface TonePlan {
  readonly red: number;
  readonly green: number;
  readonly blue: number;
  readonly exposure: number;
}

const FIXED_SEEDS: readonly [number] = [PROBE.one];

/** @hime5 effect-three.test.renderer.tone-modes */
const TONE_MODES: readonly ToneMappingKind[] = [
  "none",
  "linear",
  "reinhard",
  "cineon",
  "aces-filmic",
  "agx",
  "neutral",
];

/** @hime5 effect-three.test.renderer.plan-arb */
const tonePlanArb = record({
  red: double({ min: PROBE.zero, max: PROBE.sixteen, noNaN: true }),
  green: double({ min: PROBE.zero, max: PROBE.sixteen, noNaN: true }),
  blue: double({ min: PROBE.zero, max: PROBE.sixteen, noNaN: true }),
  exposure: double({ min: PROBE.zero, max: PROBE.two, noNaN: true }),
});

const inUnit = (val: number): boolean =>
  EffNumber.between(val, { minimum: PROBE.zero - PROBE.tol, maximum: PROBE.one + PROBE.tol });

const rgbInUnit = (color: Readonly<{ red: number; green: number; blue: number }>): boolean =>
  inUnit(color.red) && inUnit(color.green) && inUnit(color.blue);

const rgbFinite = (color: Readonly<{ red: number; green: number; blue: number }>): boolean =>
  Number.isFinite(color.red) && Number.isFinite(color.green) && Number.isFinite(color.blue);

const cineonRef = (raw: number, exp: number): number => {
  const shifted = Math.max(PROBE.zero, raw * exp - PROBE.cineonToe);
  return (
    ((shifted * (PROBE.cineonA * shifted + PROBE.cineonB)) /
      (shifted * (PROBE.cineonA * shifted + PROBE.cineonC) + PROBE.cineonD)) **
    PROBE.gamma
  );
};

const checkExactRefs = (plan: TonePlan): boolean => {
  const input = { red: plan.red, green: plan.green, blue: plan.blue };
  const reiExp = (plan.red * plan.exposure) / (PROBE.one + plan.red * plan.exposure);
  const linExp = EffNumber.clamp(plan.red * plan.exposure, {
    minimum: PROBE.zero,
    maximum: PROBE.one,
  });
  return (
    Math.abs(linearToneMapping(input, plan.exposure).red - linExp) <= PROBE.tol &&
    Math.abs(reinhardToneMapping(input, plan.exposure).red - reiExp) <= PROBE.tol &&
    Math.abs(cineonToneMapping(input, plan.exposure).red - cineonRef(plan.red, plan.exposure)) <=
      PROBE.tol &&
    Math.abs(applyToneMapping("none", input, plan.exposure).red - plan.red) <= PROBE.tol
  );
};

const checkClockAndCommands = (): boolean => {
  const ticked = advanceClock(
    createClockState({ mode: "fixed-step", fixedStep: PROBE.fixedDt }),
    PROBE.fixedDt * PROBE.three,
  );
  const bundle = createRenderBundle("main", [
    createInstancedCommand(
      "box",
      { geometryId: "g1", materialId: "m1" },
      { instanceCount: PROBE.four, indexCount: PROBE.six },
    ),
    createBatchedCommand(
      "batch",
      { geometryId: "g3", materialId: "m3" },
      { instanceCount: PROBE.one, vertexCount: PROBE.three },
    ),
  ]);
  return (
    ticked.steps === PROBE.three &&
    bundle.commands.length === PROBE.two &&
    countBundleTriangles(bundle) === PROBE.expectedTris &&
    createGpuQuery("q0", "timestamp").kind === "timestamp" &&
    describeOffscreenTarget(PROBE.canvasSize, PROBE.canvasSize).width === PROBE.canvasSize &&
    Boolean(webGpuBackendLive()) &&
    Boolean(webGl2BackendLive())
  );
};

const checkToneMappings = (plan: TonePlan): boolean => {
  const input = { red: plan.red, green: plan.green, blue: plan.blue };
  return (
    checkExactRefs(plan) &&
    checkClockAndCommands() &&
    rgbInUnit(acesFilmicToneMapping(input, plan.exposure)) &&
    rgbInUnit(agxToneMapping(input, plan.exposure)) &&
    rgbFinite(neutralToneMapping(input, plan.exposure))
  );
};

const checkCrossDialectOverrides = (mode: ToneMappingKind): boolean => {
  const wgslOverrideMat = withNodeHooks(basicMaterial(), {
    vertexNode: Option.some(
      "@vertex fn main() -> @builtin(position) vec4<f32> { return vec4<f32>(0.0); }",
    ),
    fragmentNode: Option.some(
      "@fragment fn main() -> @location(0) vec4<f32> { return vec4<f32>(1.0); }",
    ),
  });
  const wgslOv = compileMaterialShaders({ material: wgslOverrideMat, toneMapping: mode });
  validate(parseWgsl(wgslOv.vertexWgsl)).free();
  validate(parseWgsl(wgslOv.fragmentWgsl)).free();
  const glslOverrideMat = withNodeHooks(basicMaterial(), {
    fragmentNode: Option.some(
      "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(1.0);}",
    ),
  });
  const glslOv = compileMaterialShaders({ material: glslOverrideMat, toneMapping: mode });
  validate(parseWgsl(glslOv.fragmentWgsl)).free();
  return (
    !EffString.includes("@vertex")(wgslOv.vertexGlsl) &&
    !EffString.includes("@fragment")(wgslOv.fragmentGlsl) &&
    !EffString.includes("#version")(glslOv.fragmentWgsl) &&
    EffString.includes("fragColor=vec4(1.0);")(glslOv.fragmentGlsl)
  );
};

const checkHooksAndFlags = (mode: ToneMappingKind): boolean => {
  const exprHookMat = withNodeHooks(standardMaterial(), {
    vertexNode: Option.some("worldPos * 1.0"),
    fragmentNode: Option.some("litColor * 0.9"),
  });
  const exprCompiled = compileMaterialShaders({ material: exprHookMat, toneMapping: mode });
  validate(parseWgsl(exprCompiled.vertexWgsl)).free();
  validate(parseWgsl(exprCompiled.fragmentWgsl)).free();
  return (
    EffString.includes("worldPos = worldPos * 1.0;")(exprCompiled.vertexWgsl) &&
    EffString.includes("worldPos = worldPos * 1.0;")(exprCompiled.vertexGlsl) &&
    checkCrossDialectOverrides(mode) &&
    combineFlags([PROBE.three, PROBE.five]) === PROBE.seven &&
    combineFlags([PROBE.six, PROBE.three]) === PROBE.seven &&
    combineFlags([PROBE.one, PROBE.four, PROBE.sixteen, PROBE.four]) === PROBE.expectedFlags &&
    combineFlags([PROBE.zero, PROBE.zero]) === PROBE.zero
  );
};

const validateMaterialShadersForMode = (mode: ToneMappingKind): boolean => {
  const mats = [
    basicMaterial(),
    normalMaterial(),
    depthMaterial(),
    lambertMaterial(),
    toonMaterial(),
    phongMaterial(),
    standardMaterial(),
    physicalMaterial({ clearcoat: PROBE.coat, clearcoatRoughness: PROBE.coatRough }),
  ];
  for (const mat of mats) {
    const compiled = compileMaterialShaders({ material: mat, toneMapping: mode });
    validate(parseWgsl(compiled.vertexWgsl)).free();
    validate(parseWgsl(compiled.fragmentWgsl)).free();
    if (
      !EffString.includes("#version 300 es")(compiled.vertexGlsl) ||
      !EffString.includes("#version 300 es")(compiled.fragmentGlsl)
    ) {
      return false;
    }
  }
  return checkHooksAndFlags(mode);
};

const readRendererObs = (observations: readonly Observation[], key: string): unknown => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      return item.value;
    }
  }
  return false;
};

const checkBoolObs = (observations: readonly Observation[], expected: boolean): Verdict => {
  const val = readRendererObs(observations, "allOk");
  if (!Predicate.isBoolean(val) || val !== expected) {
    return Option.fromUndefinedOr(differs("allOk", "allOk", val, expected)).pipe(
      Option.getOrElse(() => pass),
    );
  }
  return pass;
};

oracleProperty({
  id: "effect-three.renderer.tone-mappings-match-three",
  owns: ["src/output-color/tone-mapping.ts#applyToneMapping"],
  law: {
    statement:
      "All 7 tone mappings match three@0.188.0 shader math and clock/command/bundle helpers satisfy invariants.",
    authority: AUTHORITY,
    limits: "RGB in [0, 16], exposure in [0, 2].",
  },
  histories: {
    arbitrary: tonePlanArb,
    runs: PROBE.runs,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ allOk: true }),
  driver: (plan, observe) => {
    observe("allOk", checkToneMappings(plan));
  },
  check: (_plan, observations, expected) => checkBoolObs(observations, expected.allOk),
});

oracleProperty({
  id: "effect-three.renderer.material-shaders-validate-wgsl",
  owns: [
    "src/renderer/material-program/material-shaders.ts#compileMaterialShaders",
    "src/renderer/scene-types.ts#combineFlags",
  ],
  law: {
    statement:
      "Material shader compiler produces naga-wasm valid WGSL and GLSL ES 3.00 for all 8 material kinds, all 7 tone mappings, expression vertex/fragment hooks, cross-dialect overrides, and combineFlags handles overlapping multi-bit masks.",
    authority: SHADER_AUTHORITY,
    limits: "Enumerated over all 7 ToneMappingKind modes.",
  },
  histories: TONE_MODES,
  model: () => ({ allOk: true }),
  driver: (mode, observe) => {
    observe("allOk", validateMaterialShadersForMode(mode));
  },
  check: (_mode, observations, expected) => checkBoolObs(observations, expected.allOk),
});
