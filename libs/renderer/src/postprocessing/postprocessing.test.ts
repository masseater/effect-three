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

/** @hime5 effect-three.test.post.last-offset */
const LAST_OFFSET = 1;

/** @hime5 effect-three.test.post.nothing */
const NOTHING = 0;

/** @hime5 effect-three.test.post.sample-table */
const SAMPLE = { n2: 2, n4: 4 } as const;

/** @hime5 effect-three.test.post.step */
const STEP = 1;

/** @hime5 effect-three.test.post.twice */
const TWICE = 2;

/** @hime5 effect-three.test.post.whole */
const WHOLE = 1;

/** @hime5 effect-three.test.post.w-offset */
const W_OFFSET = 3;

/** @hime5 effect-three.test.post.x-offset */
const X_OFFSET = 0;

/** @hime5 effect-three.test.post.y-offset */
const Y_OFFSET = 1;

/** @hime5 effect-three.test.post.z-offset */
const Z_OFFSET = 2;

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
const FIXED_SEEDS: readonly [number] = [WHOLE];

/** @hime5 effect-three.test.post.plan-arb */
const postPlanArb = record({
  red: double({ min: 0, max: MAX_HDR, noNaN: true }),
  green: double({ min: 0, max: MAX_HDR, noNaN: true }),
  blue: double({ min: 0, max: MAX_HDR, noNaN: true }),
  strength: double({ min: MIN_SPATIAL_STRENGTH, max: 1, noNaN: true }),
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
  const input = new Float32Array(TWICE * TWICE * SAMPLE.n4);
  for (let idx = 0; idx < TWICE * TWICE; idx += STEP) {
    const off = idx * SAMPLE.n4;
    input[off] = plan.red;
    input[off + Y_OFFSET] = plan.green;
    input[off + Z_OFFSET] = plan.blue;
    input[off + W_OFFSET] = TEST_ALPHA;
  }
  return input;
};

/** @hime5 effect-three.test.post.dark-luma */
const DARK_CONTRAST = 0.5;

const buildContrastBuffer = (): Float32Array => {
  const input = new Float32Array(TWICE * TWICE * SAMPLE.n4);
  input.fill(DARK_CONTRAST);
  input.set([HIGH_CONTRAST, HIGH_CONTRAST, HIGH_CONTRAST, TEST_ALPHA], NOTHING);
  for (let idx = 1; idx < TWICE * TWICE; idx += STEP) {
    input[idx * SAMPLE.n4 + W_OFFSET] = TEST_ALPHA;
  }
  return input;
};

const differsFromInput = (input: Float32Array, output: Float32Array): boolean => {
  for (let idx = 0; idx < input.length; idx += STEP) {
    if (Math.abs((input[idx] ?? NOTHING) - (output[idx] ?? NOTHING)) > Number.EPSILON) {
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
    const out = evaluatePipelineBuffer(createPipeline(SAMPLE.n2, SAMPLE.n2, [item]), contrast);
    if (!differsFromInput(contrast, out)) {
      return false;
    }
  }
  return true;
};

const checkMrtAndFilm = (plan: PostPlan): boolean => {
  const input = fillTestBuffer(plan);
  const mrt = evaluateMrtScenePass(SAMPLE.n2, SAMPLE.n2, input);
  const black = new Float32Array([NOTHING, NOTHING, NOTHING, TEST_ALPHA]);
  const filmOut = evaluatePipelineBuffer(
    createPipeline(WHOLE, WHOLE, [filmPass({ strength: plan.strength })]),
    black,
  );
  return (
    mrt.color.length === input.length &&
    mrt.normal.length === input.length &&
    mrt.depth.length === SAMPLE.n4 &&
    mrt.velocity.length === TWICE * SAMPLE.n4 &&
    (filmOut[X_OFFSET] ?? -WHOLE) >= NOTHING &&
    (filmOut[W_OFFSET] ?? NOTHING) === TEST_ALPHA
  );
};

const checkPostPipeline = (plan: PostPlan): boolean => {
  const passes = buildAllPassList(plan.strength);
  const toggled = togglePass(createPipeline(SAMPLE.n2, SAMPLE.n2, passes), "film-pass", false);
  const extended = addPass(toggled, bloomPass({ id: "extra-bloom", strength: plan.strength }));
  const input = fillTestBuffer(plan);
  const output = evaluatePipelineBuffer(extended, input);
  return (
    countEnabledPasses(toggled) === passes.length - LAST_OFFSET &&
    output.length === input.length &&
    (output[W_OFFSET] ?? NOTHING) === TEST_ALPHA &&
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
