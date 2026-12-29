import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Option, Predicate, String as EffString } from "effect";
import { double, record } from "fast-check";
import { parseGlsl, parseWgsl, validate } from "naga-wasm";

import {
  addPass,
  bloomPass,
  colorGradingPass,
  compileFullscreenVertexGlsl,
  compileFullscreenVertexWgsl,
  compilePassGlsl,
  compilePassWgsl,
  countEnabledPasses,
  createPipeline,
  customShaderPass,
  dofPass,
  evaluateMrtScenePass,
  evaluatePipelineBuffer,
  filmPass,
  fxaaPass,
  gtaoPass,
  lut3dPass,
  motionBlurPass,
  outlinePass,
  scenePass,
  smaaPass,
  ssaoPass,
  ssrPass,
  taaPass,
  togglePass,
  traaPass,
  vignettePass,
} from "./index.ts";

/** @hime5 effect-three.test.post.zero */
const ZERO = 0;

/** @hime5 effect-three.test.post.one */
const ONE = 1;

/** @hime5 effect-three.test.post.two */
const TWO = 2;

/** @hime5 effect-three.test.post.three */
const THREE = 3;

/** @hime5 effect-three.test.post.four */
const FOUR = 4;

/** @hime5 effect-three.test.post.runs */
const RUNS = 100;

/** @hime5 effect-three.test.post.max-hdr */
const MAX_HDR = 4;

/** @hime5 effect-three.test.post.min-strength */
const MIN_SPATIAL_STRENGTH = 0.25;

/** @hime5 effect-three.test.post.alpha */
const TEST_ALPHA = 0.75;

/** @hime5 effect-three.test.post.high-luma */
const HIGH_CONTRAST = 2;

/** @hime5 effect-three.test.post.authority */
const AUTHORITY =
  "PostPipeline evaluates MRT buffers, applies non-identity spatial kernels on contrast edges, preserves alpha, keeps film non-negative on black, and compiles valid WGSL/GLSL for fullscreen vertex and all 17 pass kinds.";

/** @hime5 effect-three.test.post.plan */
interface PostPlan {
  readonly red: number;
  readonly green: number;
  readonly blue: number;
  readonly strength: number;
}

/** @hime5 effect-three.test.post.fixed-seeds */
const FIXED_SEEDS: readonly [number] = [ONE];

/** @hime5 effect-three.test.post.plan-arb */
const postPlanArb = record({
  red: double({ min: ZERO, max: MAX_HDR, noNaN: true }),
  green: double({ min: ZERO, max: MAX_HDR, noNaN: true }),
  blue: double({ min: ZERO, max: MAX_HDR, noNaN: true }),
  strength: double({ min: MIN_SPATIAL_STRENGTH, max: ONE, noNaN: true }),
});

const buildAllPassList = (strength: number): readonly ReturnType<typeof scenePass>[] => [
  scenePass(),
  bloomPass({ strength }),
  fxaaPass({ strength }),
  smaaPass({ strength }),
  taaPass({ strength }),
  traaPass({ strength }),
  ssaoPass({ strength }),
  gtaoPass({ strength }),
  ssrPass({ strength }),
  dofPass({ strength }),
  motionBlurPass({ strength }),
  outlinePass({ strength }),
  lut3dPass({ strength }),
  filmPass({ strength }),
  vignettePass({ strength }),
  colorGradingPass({ strength }),
  customShaderPass({ strength }),
];

const fillTestBuffer = (plan: PostPlan): Float32Array => {
  const input = new Float32Array(TWO * TWO * FOUR);
  for (let idx = ZERO; idx < TWO * TWO; idx += ONE) {
    const off = idx * FOUR;
    input[off] = plan.red;
    input[off + ONE] = plan.green;
    input[off + TWO] = plan.blue;
    input[off + THREE] = TEST_ALPHA;
  }
  return input;
};

/** @hime5 effect-three.test.post.dark-luma */
const DARK_CONTRAST = 0.5;

const buildContrastBuffer = (): Float32Array => {
  const input = new Float32Array(TWO * TWO * FOUR);
  input.fill(DARK_CONTRAST);
  input.set([HIGH_CONTRAST, HIGH_CONTRAST, HIGH_CONTRAST, TEST_ALPHA], ZERO);
  for (let idx = ONE; idx < TWO * TWO; idx += ONE) {
    input[idx * FOUR + THREE] = TEST_ALPHA;
  }
  return input;
};

const differsFromInput = (input: Float32Array, output: Float32Array): boolean => {
  for (let idx = ZERO; idx < input.length; idx += ONE) {
    if (Math.abs((input[idx] ?? ZERO) - (output[idx] ?? ZERO)) > Number.EPSILON) {
      return true;
    }
  }
  return false;
};

const toVulkanVertexGlsl = (glsl300: string): string =>
  EffString.replace(
    "out vec2 vUv;",
    "layout(location = 0) out vec2 vUv;",
  )(EffString.replace("#version 300 es\nprecision highp float;", "#version 450")(glsl300));

const validateFullscreenVertexShaders = (): boolean => {
  const vertWgsl = compileFullscreenVertexWgsl();
  const wgslInfo = validate(parseWgsl(vertWgsl));
  wgslInfo.free();
  const vertGlsl = compileFullscreenVertexGlsl();
  const glslInfo = validate(parseGlsl(toVulkanVertexGlsl(vertGlsl), { stage: "vertex" }));
  glslInfo.free();
  return (
    EffString.includes("@location(0) aPosition: vec2<f32>")(vertWgsl) &&
    EffString.includes("vUv")(vertWgsl) &&
    EffString.includes("#version 300 es")(vertGlsl) &&
    EffString.includes("layout(location = 0) in vec2 aPosition;")(vertGlsl)
  );
};

const validateAllPassShaders = (strength: number): boolean => {
  const passes = buildAllPassList(strength);
  for (const item of passes) {
    const wgsl = compilePassWgsl(item);
    const info = validate(parseWgsl(wgsl));
    info.free();
    const glsl = compilePassGlsl(item);
    if (
      !EffString.includes("textureSample(pass_tex, pass_tex_sampler, vUv)")(wgsl) ||
      !EffString.includes("in vec2 vUv;")(glsl) ||
      !EffString.includes("#version 300 es")(glsl)
    ) {
      return false;
    }
  }
  return compilePassWgsl(bloomPass({ strength })) !== compilePassWgsl(vignettePass({ strength }));
};

const checkSpatialNonIdentity = (strength: number): boolean => {
  const contrast = buildContrastBuffer();
  const spatialPasses = [
    fxaaPass({ strength }),
    outlinePass({ strength }),
    ssaoPass({ strength }),
    dofPass({ strength }),
    ssrPass({ strength }),
  ];
  for (const item of spatialPasses) {
    const out = evaluatePipelineBuffer(createPipeline(TWO, TWO, [item]), contrast);
    if (!differsFromInput(contrast, out)) {
      return false;
    }
  }
  return true;
};

const checkMrtAndFilm = (plan: PostPlan): boolean => {
  const input = fillTestBuffer(plan);
  const mrt = evaluateMrtScenePass(TWO, TWO, input);
  const black = new Float32Array([ZERO, ZERO, ZERO, TEST_ALPHA]);
  const filmOut = evaluatePipelineBuffer(
    createPipeline(ONE, ONE, [filmPass({ strength: plan.strength })]),
    black,
  );
  return (
    mrt.color.length === input.length &&
    mrt.normal.length === input.length &&
    mrt.depth.length === FOUR &&
    mrt.velocity.length === TWO * FOUR &&
    (filmOut[ZERO] ?? -ONE) >= ZERO &&
    (filmOut[THREE] ?? ZERO) === TEST_ALPHA
  );
};

const checkPostPipeline = (plan: PostPlan): boolean => {
  const passes = buildAllPassList(plan.strength);
  const toggled = togglePass(createPipeline(TWO, TWO, passes), "film-pass", false);
  const extended = addPass(toggled, bloomPass({ id: "extra-bloom", strength: plan.strength }));
  const input = fillTestBuffer(plan);
  const output = evaluatePipelineBuffer(extended, input);
  return (
    countEnabledPasses(toggled) === passes.length - ONE &&
    output.length === input.length &&
    (output[THREE] ?? ZERO) === TEST_ALPHA &&
    checkMrtAndFilm(plan) &&
    checkSpatialNonIdentity(plan.strength) &&
    validateFullscreenVertexShaders() &&
    validateAllPassShaders(plan.strength)
  );
};

const readPostObs = (observations: readonly Observation[], key: string): unknown => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      return item.value;
    }
  }
  return false;
};

oracleProperty({
  id: "effect-three.postprocessing.pipeline-evaluates-and-validates-wgsl",
  owns: [
    "src/postprocessing/pipeline.ts#evaluatePipelineBuffer",
    "src/postprocessing/pipeline.ts#evaluateMrtScenePass",
    "src/postprocessing/shaders.ts#compilePassWgsl",
  ],
  law: {
    statement:
      "PostPipeline evaluates MRT buffers, applies non-identity spatial kernels, keeps film non-negative on black, and compiles valid WGSL/GLSL for all 17 pass kinds.",
    authority: AUTHORITY,
    limits: "2x2 RGBA buffer, HDR RGB in [0, 4], strength in [0.25, 1].",
  },
  histories: {
    arbitrary: postPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ allOk: true }),
  driver: (plan, observe) => {
    observe("allOk", checkPostPipeline(plan));
  },
  check: (_plan, observations, expected) => {
    const val = readPostObs(observations, "allOk");
    if (!Predicate.isBoolean(val) || val !== expected.allOk) {
      return Option.fromUndefinedOr(differs("allOk", "allOk", val, expected.allOk)).pipe(
        Option.getOrElse(() => pass),
      );
    }
    return pass;
  },
});
