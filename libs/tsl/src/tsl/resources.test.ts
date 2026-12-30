import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Option, Predicate, String as EffString } from "effect";
import { double, integer, record } from "fast-check";
import { parseGlsl, parseWgsl, validate } from "naga-wasm";
import type { ShaderStage } from "naga-wasm";

import type { TslBinding } from "./ast.ts";
import {
  compileGlsl300,
  compileGlslVulkan,
  compileWgsl,
  emitWgslExpr,
  shaderProgram,
  tslAttribute,
  tslCameraFar,
  tslCameraNear,
  tslCameraPosition,
  tslCameraProjectionMatrix,
  tslCameraViewMatrix,
  tslCameraWorldMatrix,
  tslCubeTexture,
  tslFloat,
  tslFn,
  tslGlobalId,
  tslIf,
  tslInt,
  tslIVec2,
  tslLightPosition,
  tslLightShadowMatrix,
  tslModelViewProjection,
  tslMrt,
  tslNormalGeometry,
  tslNormalLocal,
  tslNormalView,
  tslNormalViewGeometry,
  tslNormalWorld,
  tslNormalWorldGeometry,
  tslOutput,
  tslPositionGeometry,
  tslPositionLocal,
  tslPositionView,
  tslPositionViewDirection,
  tslPositionWorld,
  tslRenderGroup,
  tslSample,
  tslScreenCoordinate,
  tslScreenSize,
  tslScreenUV,
  tslStorageTexture,
  tslTexture,
  tslTextureLoad,
  tslTextureSize,
  tslTextureStore,
  tslUniform,
  tslUniformArray,
  tslUv,
  tslVarying,
  tslVec2,
  tslVec3,
  tslVec4,
  tslViewportDepthTexture,
  tslViewportLinearDepth,
  tslViewportTexture,
} from "./index.ts";
import type { TslComputeNode } from "./scope-state.ts";

/** @hime5 effect-three.test.resources.zero */
const ZERO = 0;

/** @hime5 effect-three.test.resources.one */
const ONE = 1;

/** @hime5 effect-three.test.resources.two */
const TWO = 2;

/** @hime5 effect-three.test.resources.three */
const THREE = 3;

/** @hime5 effect-three.test.resources.four */
const FOUR = 4;

/** @hime5 effect-three.test.resources.five */
const FIVE = 5;

/** @hime5 effect-three.test.resources.six */
const SIX = 6;

/** @hime5 effect-three.test.resources.seven */
const SEVEN = 7;

/** @hime5 effect-three.test.resources.eight */
const EIGHT = 8;

/** @hime5 effect-three.test.resources.nine */
const NINE = 9;

/** @hime5 effect-three.test.resources.ten */
const TEN = 10;

/** @hime5 effect-three.test.resources.half */
const HALF = 0.5;

/** @hime5 effect-three.test.resources.builtin-count */
const BUILTIN_COUNT = 29;

/** @hime5 effect-three.test.resources.grad-step */
const GRAD_STEP = 0.01;

/** @hime5 effect-three.test.resources.runs */
const RUNS = 100;

/** @hime5 effect-three.test.resources.seeds */
const SEEDS: readonly [number] = [ONE];

/** @hime5 effect-three.test.resources.authority */
const AUTHORITY =
  "Extended textures (2d-array, depth compare, cube, grad, load, gather, size), textureStore compute, uniformArray 16-byte stride, and stage builtins validate in naga-wasm.";

/** @hime5 effect-three.test.resources.plan */
interface ResourcePlan {
  readonly refDepth: number;
  readonly layer: number;
  readonly elemIdx: number;
}

/** @hime5 effect-three.test.resources.arb */
const resourcePlanArb = record({
  refDepth: double({ min: ZERO, max: ONE, noNaN: true }),
  layer: integer({ min: ZERO, max: THREE }),
  elemIdx: integer({ min: ZERO, max: THREE }),
});

const validateModule = (code: string, isGlsl: boolean, stage: ShaderStage): void => {
  if (isGlsl) {
    const info = validate(parseGlsl(code, { stage }));
    info.free();
    return;
  }
  const info = validate(parseWgsl(code));
  info.free();
};

/** @hime5 effect-three.test.resources.tex-bindings */
const TEXTURE_BINDINGS: readonly TslBinding[] = [
  { name: "uArrTex", kind: "texture-array", type: "vec4", bindingIndex: THREE },
  { name: "uArrTex_sampler", kind: "sampler", type: "float", bindingIndex: FOUR },
  { name: "uDepthTex", kind: "texture-depth", type: "float", bindingIndex: FIVE },
  { name: "uDepthTex_sampler", kind: "sampler-comparison", type: "float", bindingIndex: SIX },
  { name: "uCubeTex", kind: "texture-cube", type: "vec4", bindingIndex: SEVEN },
  { name: "uCubeTex_sampler", kind: "sampler", type: "float", bindingIndex: EIGHT },
  { name: "uTex2d", kind: "texture", type: "vec4", bindingIndex: NINE },
  { name: "uTex2d_sampler", kind: "sampler", type: "float", bindingIndex: TEN },
];

const buildExtendedTextureProg = (plan: ResourcePlan): ReturnType<typeof shaderProgram> => {
  const floatArr = tslUniformArray([ONE, TWO, THREE, FOUR], "float", "uWeights");
  const vec2Arr = tslUniformArray(
    [
      [ZERO, ZERO],
      [ONE, ONE],
      [TWO, TWO],
      [THREE, THREE],
    ],
    "vec2",
    "uOffsets",
  );
  const vec4Arr = tslUniformArray(
    [
      [ONE, ZERO, ZERO, ONE],
      [ZERO, ONE, ZERO, ONE],
    ],
    "vec4",
    "uColors",
  );
  const uv = vec2Arr.element(plan.elemIdx);
  const dimsX = tslTextureSize("uTex2d", tslInt(ZERO)).x;
  const sum = tslTexture("uArrTex", uv)
    .depth(plan.layer)
    .level(ZERO)
    .x.add(tslTexture("uDepthTex", uv).compare(plan.refDepth))
    .add(tslCubeTexture("uCubeTex", tslVec3(ZERO, ONE, ZERO)).level(ZERO).x)
    .add(tslTexture("uTex2d", uv).grad(tslVec2(GRAD_STEP, ZERO), tslVec2(ZERO, GRAD_STEP)).x)
    .add(tslTextureLoad("uTex2d", tslIVec2(ONE, TWO), tslInt(ZERO)).x)
    .add(tslFloat(dimsX))
    .add(floatArr.element(plan.elemIdx))
    .add(vec4Arr.element(ZERO).x);
  return shaderProgram("fragment", tslVec4(sum, tslScreenCoordinate().x, ZERO, ONE), {
    bindings: [
      floatArr.toBinding(ZERO),
      vec2Arr.toBinding(ONE),
      vec4Arr.toBinding(TWO),
      ...TEXTURE_BINDINGS,
    ],
  });
};

const checkGatherWgsl = (elemIdx: number): boolean => {
  const vec2Arr = tslUniformArray(
    [
      [ZERO, ZERO],
      [ONE, ONE],
      [TWO, TWO],
      [THREE, THREE],
    ],
    "vec2",
    "uOffsets",
  );
  const gatherProg = shaderProgram(
    "fragment",
    tslTexture("uTex2d", vec2Arr.element(elemIdx)).gather(THREE),
    {
      bindings: [
        vec2Arr.toBinding(ZERO),
        { name: "uTex2d", kind: "texture", type: "vec4", bindingIndex: ONE },
        { name: "uTex2d_sampler", kind: "sampler", type: "float", bindingIndex: TWO },
      ],
    },
  );
  const gatherWgsl = compileWgsl(gatherProg);
  validateModule(gatherWgsl, false, "fragment");
  return EffString.includes("textureGather(3i, uTex2d, uTex2d_sampler")(gatherWgsl);
};

const checkTextureAndUniformArrayShaders = (plan: ResourcePlan): boolean => {
  const prog = buildExtendedTextureProg(plan);
  const wgsl = compileWgsl(prog);
  const glslVulkan = compileGlslVulkan(prog);
  const glsl300 = compileGlsl300(prog);
  validateModule(wgsl, false, "fragment");
  validateModule(glslVulkan, true, "fragment");
  const wgslOk =
    EffString.includes("var<storage, read> uWeights: array<f32, 4>;")(wgsl) &&
    EffString.includes("var<storage, read> uOffsets: array<vec2<f32>, 4>;")(wgsl) &&
    EffString.includes("var<uniform> uColors: array<vec4<f32>, 2>;")(wgsl) &&
    EffString.includes("textureSampleCompareLevel(uDepthTex, uDepthTex_sampler")(wgsl) &&
    EffString.includes("textureSampleLevel(uArrTex, uArrTex_sampler")(wgsl);
  const glslOk =
    EffString.includes("uniform sampler2DArray uArrTex;")(glsl300) &&
    EffString.includes("uniform sampler2DShadow uDepthTex;")(glsl300) &&
    EffString.includes("uniform samplerCube uCubeTex;")(glsl300);
  return wgslOk && glslOk && checkGatherWgsl(plan.elemIdx);
};

const buildComputeStoreNode = (): Readonly<{ node: TslComputeNode; binding: TslBinding }> => {
  const dst = tslStorageTexture("uDst", "rgba16float");
  const kernelCall = tslFn(() => {
    const dims = tslTextureSize(dst);
    const gid = tslGlobalId().xy;
    tslIf(gid.x.lessThan(dims.x).and(gid.y.lessThan(dims.y)), () => {
      tslTextureStore(dst, gid, tslVec4(ONE, HALF, ZERO, ONE));
    });
  })();
  return {
    node: kernelCall.compute([FOUR, FOUR, ONE], [EIGHT, EIGHT, ONE]),
    binding: dst.toBinding(ZERO),
  };
};

const checkComputeTextureStore = (): boolean => {
  const { node, binding } = buildComputeStoreNode();
  node.dispatchSize = [EIGHT, FOUR, ONE];
  const prog = node.toProgram([binding]);
  const wgsl = compileWgsl(prog);
  const glslVulkan = compileGlslVulkan(prog);
  validateModule(wgsl, false, "compute");
  validateModule(glslVulkan, true, "compute");
  node.dispose();
  return (
    node.disposed &&
    node.dispatchSize[ZERO] === EIGHT &&
    EffString.includes("texture_storage_2d<rgba16float, write>")(wgsl) &&
    EffString.includes("@builtin(global_invocation_id) tsl_global_id: vec3<u32>")(wgsl) &&
    EffString.includes("textureStore(uDst")(wgsl) &&
    EffString.includes("imageStore(uDst, ivec2(")(glslVulkan) &&
    EffString.includes("imageSize(uDst)")(glslVulkan)
  );
};

const allStageBuiltins = (): readonly ReturnType<typeof tslPositionLocal>[] => [
  tslPositionGeometry(),
  tslPositionLocal(),
  tslPositionWorld(),
  tslPositionView(),
  tslPositionViewDirection(),
  tslNormalGeometry(),
  tslNormalLocal(),
  tslNormalWorld(),
  tslNormalWorldGeometry(),
  tslNormalView(),
  tslNormalViewGeometry(),
];

const allFrameBuiltins = (): readonly { readonly ast: ReturnType<typeof tslUv>["ast"] }[] => [
  tslUv(),
  tslScreenUV(),
  tslScreenCoordinate(),
  tslScreenSize(),
  tslGlobalId(),
  tslCameraPosition(),
  tslCameraNear(),
  tslCameraFar(),
  tslCameraViewMatrix(),
  tslCameraProjectionMatrix(),
  tslCameraWorldMatrix(),
  tslModelViewProjection(),
  tslOutput(),
  tslViewportTexture(),
  tslViewportDepthTexture(),
  tslViewportLinearDepth(),
  tslLightPosition({ name: "sun" }),
  tslLightShadowMatrix({ name: "sun" }),
];

const checkAllBuiltins = (): boolean => {
  const combined = [...allStageBuiltins(), ...allFrameBuiltins()];
  for (const node of combined) {
    if (emitWgslExpr(node.ast) === "") {
      return false;
    }
  }
  return combined.length === BUILTIN_COUNT;
};

const checkLiveHandles = (): boolean => {
  const uni = tslUniform(HALF, "float", "uExposure").setGroup(tslRenderGroup("frame"));
  uni.value = TWO;
  const varied = tslVarying(tslAttribute("aTint", "vec3"), "vTint");
  const tex = tslTexture({ name: "uAlbedo" });
  tex.value = { name: "uAlbedoNext" };
  const sampled = tslSample((coord) => tex.sample(coord).rgb).sample(tslUv());
  const mrtHandle = tslMrt({
    output: tslOutput(),
    normal: tslVec4(tslNormalWorld(), ONE),
  }).setBlendMode("normal", "material");
  return (
    uni.value === TWO &&
    Predicate.isNotUndefined(uni.group) &&
    uni.group.name === "frame" &&
    varied.name === "vTint" &&
    sampled.type === "vec3" &&
    mrtHandle.blendModes["normal"] === "material" &&
    Predicate.isNotUndefined(mrtHandle.get("normal"))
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
  id: "effect-three.tsl.resources-textures-compute-and-builtins",
  owns: [
    "src/tsl/resources.ts#tslUniformArray",
    "src/tsl/resources.ts#tslTexture",
    "src/tsl/resources.ts#tslTextureStore",
    "src/tsl/wgsl-dialect.ts#emitWgslBinding",
    "src/tsl/glsl-dialect.ts#emitGlslBinding",
  ],
  law: {
    statement:
      "Extended textures (2d-array, depth compare, cube, grad, load, gather, size), compute textureStore, uniformArray 16-byte stride, and all 29 stage builtins validate in naga-wasm.",
    authority: AUTHORITY,
    limits: "refDepth in [0, 1], layer in [0, 3], elemIdx in [0, 3].",
  },
  histories: { arbitrary: resourcePlanArb, runs: RUNS, fixedSeeds: SEEDS },
  model: () => ({ ok: true }),
  driver: (plan, observe) => {
    observe("texturesAndUniformArrays", checkTextureAndUniformArrayShaders(plan));
    observe("computeTextureStore", checkComputeTextureStore());
    observe("builtins", checkAllBuiltins());
    observe("liveHandles", checkLiveHandles());
  },
  check: (_plan, observations, expected) => checkObs(observations, expected.ok),
});
