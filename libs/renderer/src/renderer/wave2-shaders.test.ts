import { createDirectionalShadowCaster, tslShadow } from "@effect-three/shading/lights";
import {
  createMeshStandardNodeMaterial,
  createNodeMaterial,
  standardMaterial,
} from "@effect-three/shading/materials";
import {
  createDepthTexture,
  cubeTexture,
  dataArrayTexture,
  texture2D,
} from "@effect-three/shading/textures";
import {
  tslAttribute,
  tslCubeTexture,
  tslFloat,
  tslFn,
  tslNormalLocal,
  tslNormalView,
  tslPositionLocal,
  tslPositionView,
  tslScreenSize,
  tslScreenUV,
  tslStorageTexture,
  tslTexture,
  tslUVec2,
  tslUniform,
  tslUniformArray,
  tslUv,
  tslVarying,
  tslVec2,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as EffArray, Option, Predicate, String as EffString } from "effect";
import { parseGlsl, parseWgsl, validate } from "naga-wasm";
import type { ShaderStage } from "naga-wasm";

import {
  compileMaterialShaders,
  compileShadowMaterialShaders,
  computeLightShadowMatrix,
  createCanvasTarget,
  createPrewarmController,
  extractVertexLayoutSchema,
} from "./index.ts";
import { computeMaterialHooksKey } from "./material-program/index.ts";
import { packUserUniformsBuffer } from "./surface-nodes/index.ts";

/** @hime5 effect-three.test.wave2-shaders.nums */
const PROBE = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  eight: 8,
  ten: 10,
  twelve: 12,
  sixteen: 16,
  half: 0.5,
  quarter: 0.25,
  high: 0.85,
  twoHalf: 2.5,
  threeHalf: 3.5,
  eps: 1e-5,
  sizeSmall: 64,
} as const;

type ShaderToneMode = NonNullable<Parameters<typeof compileMaterialShaders>[0]["toneMapping"]>;

type GeomArg = Parameters<typeof extractVertexLayoutSchema>[0];

/** @hime5 effect-three.test.wave2-shaders.authority */
const AUTHORITY =
  "Wave 2b shader compiler emits naga-wasm valid WGSL and GLSL ES 3.00 across custom attributes/varyings, user uniforms/arrays/textures/depth-textures/storage-textures, instancing, shadow maps, fullscreen quads, HDR unclamped toneMapped=false, setupPositionView projection, distinct setup hook keys, and backend-matching shadow matrices.";

/** @hime5 effect-three.test.wave2-shaders.modes */
const MODES: readonly ShaderToneMode[] = ["none", "aces-filmic", "neutral"];

const validateWgslClean = (source: string): boolean => {
  const mod = parseWgsl(source);
  validate(mod).free();
  mod.free();
  return true;
};

const isBareVaryingLine = (line: string): boolean =>
  EffString.startsWith("in ")(line) ||
  EffString.startsWith("out ")(line) ||
  EffString.startsWith("flat ")(line);

/** @hime5 effect-three.test.wave2-shaders.sampler-lift-map */
const SAMPLER_LIFT_MAP: Readonly<Record<string, readonly [string, string]>> = {
  sampler2D: ["texture2D", "sampler"],
  sampler2DArray: ["texture2DArray", "sampler"],
  samplerCube: ["textureCube", "sampler"],
  sampler2DShadow: ["texture2D", "samplerShadow"],
};

class GlslVulkanLifter {
  readonly #out: string[] = [];
  readonly #ubo: string[] = [];
  readonly #samplers: { readonly name: string; readonly kind: string }[] = [];
  #loc = PROBE.zero;
  #bind = PROBE.one;
  #uboLine: number = PROBE.one;

  #liftSampler(line: string): void {
    const clean = EffString.replaceAll("highp ", "")(line);
    const parts = EffString.split(" ")(EffString.replace(";", "")(clean));
    const kind = parts[PROBE.one] ?? "sampler2D";
    const name = parts[PROBE.two] ?? "tex";
    const [texType, sampType] = SAMPLER_LIFT_MAP[kind] ?? ["texture2D", "sampler"];
    this.#out.push(
      `layout(set = 0, binding = ${String(this.#bind)}) uniform ${texType} ${name};`,
      `layout(set = 0, binding = ${String(this.#bind + PROBE.one)}) uniform ${sampType} ${name}_s;`,
    );
    this.#bind += PROBE.two;
    this.#samplers.push({ name, kind });
  }

  #rewriteCalls(line: string): string {
    let cur = EffString.replaceAll("gl_VertexID", "gl_VertexIndex")(line);
    for (const item of this.#samplers) {
      const combo = `${item.kind}(${item.name}, ${item.name}_s)`;
      cur = EffString.replaceAll(`texture(${item.name}, `, `texture(${combo}, `)(cur);
      cur = EffString.replaceAll(`textureLod(${item.name}, `, `textureLod(${combo}, `)(cur);
    }
    return cur;
  }

  #pushLine(line: string): void {
    if (EffString.startsWith("#version")(line)) {
      this.#out.push("#version 450");
    } else if (EffString.startsWith("precision ")(line)) {
      this.#loc += PROBE.zero;
    } else if (EffString.startsWith("uniform ")(line)) {
      if (EffString.includes("sampler")(line)) {
        this.#liftSampler(line);
      } else {
        this.#ubo.push(`  ${EffString.slice(PROBE.eight)(line)}`);
      }
    } else if (isBareVaryingLine(line)) {
      this.#out.push(`layout(location = ${String(this.#loc)}) ${line}`);
      this.#loc += PROBE.one;
    } else {
      this.#out.push(this.#rewriteCalls(line));
    }
  }

  public lift(glsl300: string): string {
    for (const line of EffString.split("\n")(glsl300)) {
      this.#pushLine(line);
      if (line === "};") {
        this.#uboLine = this.#out.length;
      }
    }
    if (this.#ubo.length > PROBE.zero) {
      this.#out.splice(
        this.#uboLine,
        PROBE.zero,
        "layout(set = 0, binding = 0) uniform _GlslUbo {",
        ...this.#ubo,
        "};",
      );
    }
    return EffArray.join(this.#out, "\n");
  }
}

const validateGlslClean = (
  source: string,
  stage: Extract<ShaderStage, "vertex" | "fragment">,
): boolean => {
  const mod = parseGlsl(new GlslVulkanLifter().lift(source), { stage });
  validate(mod).free();
  mod.free();
  return true;
};

const validateShaderPair = (
  compiled: ReturnType<typeof compileMaterialShaders>,
  includeShadow = true,
): boolean => {
  const mainOk =
    validateWgslClean(compiled.vertexWgsl) &&
    validateWgslClean(compiled.fragmentWgsl) &&
    validateGlslClean(compiled.vertexGlsl, "vertex") &&
    validateGlslClean(compiled.fragmentGlsl, "fragment");
  if (!includeShadow) {
    return mainOk;
  }
  return (
    mainOk &&
    validateWgslClean(compiled.shadowVertexWgsl) &&
    validateWgslClean(compiled.shadowFragmentWgsl) &&
    validateGlslClean(compiled.shadowVertexGlsl, "vertex") &&
    validateGlslClean(compiled.shadowFragmentGlsl, "fragment")
  );
};

const makeTestAttr = (
  array: Float32Array | Uint16Array,
  itemSize: number,
  stepMode?: GeomArg["attributes"][string]["stepMode"],
): GeomArg["attributes"][string] => {
  const count = Math.trunc(array.length / itemSize);
  if (Predicate.isNotUndefined(stepMode)) {
    return { array, itemSize, count, normalized: false, usage: "static-draw", stepMode };
  }
  return { array, itemSize, count, normalized: false, usage: "static-draw" };
};

const buildGeometryWithExtraAttrs = (): GeomArg => ({
  attributes: {
    position: makeTestAttr(new Float32Array(PROBE.three * PROBE.three), PROBE.three),
    normal: makeTestAttr(new Float32Array(PROBE.three * PROBE.three), PROBE.three),
    uv: makeTestAttr(new Float32Array(PROBE.three * PROBE.two), PROBE.two),
  },
  extraAttributes: {
    skinIndex: makeTestAttr(new Uint16Array(PROBE.three * PROBE.four), PROBE.four),
    skinWeight: makeTestAttr(new Float32Array(PROBE.three * PROBE.four), PROBE.four),
    aInstance: makeTestAttr(new Float32Array(PROBE.four * PROBE.three), PROBE.three, "instance"),
  },
  index: Option.none(),
  groups: [],
  boundingBox: Option.none(),
  boundingSphere: Option.none(),
});

const applyBaseSurfaceHooks = (mat: ReturnType<typeof createNodeMaterial>): void => {
  mat.colorNode = tslVec3(PROBE.high, PROBE.half, PROBE.quarter);
  mat.emissiveNode = tslVec3(PROBE.quarter, PROBE.zero, PROBE.quarter);
  mat.opacityNode = tslFloat(PROBE.high);
  mat.roughnessNode = tslFloat(PROBE.half);
  mat.metalnessNode = tslFloat(PROBE.quarter);
  mat.normalNode = tslNormalLocal();
  mat.positionNode = tslPositionLocal();
};

const buildFullyHookedMaterial = (): ReturnType<typeof createNodeMaterial> => {
  const mat = createMeshStandardNodeMaterial({ id: "wave2-hooked-mat", premultipliedAlpha: true });
  applyBaseSurfaceHooks(mat);
  mat.maskNode = tslFloat(PROBE.one).greaterThan(PROBE.quarter);
  mat.backdropNode = tslVec3(PROBE.quarter, PROBE.quarter, PROBE.half);
  mat.backdropAlphaNode = tslFloat(PROBE.quarter);
  mat.mrtNode = tslVec4(PROBE.half, PROBE.half, PROBE.one, PROBE.one);
  mat.setupPosition = (): ReturnType<typeof tslPositionLocal> => tslPositionLocal();
  mat.setupPositionView = (): ReturnType<typeof tslPositionView> => tslPositionView();
  mat.setupFog = (_ctx, input): typeof input => input;
  return mat;
};

const verifyHookedAndShadowShaders = (mode: ShaderToneMode): boolean => {
  const layout = extractVertexLayoutSchema(buildGeometryWithExtraAttrs());
  const mat = buildFullyHookedMaterial();
  const sun = createDirectionalShadowCaster({ id: "hooked-sun" });
  const compiled = compileMaterialShaders({
    material: mat,
    toneMapping: mode,
    vertexLayout: layout,
    outputs: { names: ["output", "normal"], nodes: {} },
    hasInstanceMatrix: true,
    lightShadowNodes: [{ slot: PROBE.zero, node: tslShadow(sun) }],
    sceneFogNode: tslVec3(PROBE.quarter, PROBE.quarter, PROBE.quarter),
  });
  const shadow = compileShadowMaterialShaders(mat.toDescriptor(), layout.extras, "webgpu");
  return (
    validateShaderPair(compiled) &&
    validateWgslClean(shadow.shadowVertexWgsl) &&
    EffString.includes("color1: vec4<f32>")(compiled.fragmentWgsl) &&
    EffString.includes("in_projection * vec4<f32>(viewPos, 1.0)")(compiled.vertexWgsl) &&
    EffString.includes("in_projection * vec4(viewPos, 1.0)")(compiled.vertexGlsl) &&
    EffString.includes("aInstMat0")(compiled.vertexWgsl) &&
    EffString.includes("aInstMat0")(compiled.shadowVertexWgsl) &&
    EffString.includes("textureSampleCompareLevel(")(compiled.fragmentWgsl) &&
    EffString.includes("sampler2DShadow")(compiled.fragmentGlsl)
  );
};

const checkUserResPackedValues = (compiled: ReturnType<typeof compileMaterialShaders>): boolean => {
  const packed = new Float32Array(packUserUniformsBuffer(compiled.userUniforms));
  const first = compiled.userUniforms[PROBE.zero];
  if (Predicate.isNotUndefined(first) && Predicate.isNotUndefined(first.length)) {
    return (
      Math.abs((packed[PROBE.zero] ?? PROBE.zero) - PROBE.quarter) < PROBE.eps &&
      Math.abs((packed[PROBE.four] ?? PROBE.zero) - PROBE.half) < PROBE.eps &&
      Math.abs((packed[PROBE.sixteen] ?? PROBE.zero) - PROBE.threeHalf) < PROBE.eps
    );
  }
  return Math.abs((packed[PROBE.zero] ?? PROBE.zero) - PROBE.threeHalf) < PROBE.eps;
};

const readDepths = (extra: ReturnType<typeof tslFloat>): ReturnType<typeof tslVec3> => {
  const compared = createDepthTexture({ id: "tdcmp", width: PROBE.two, height: PROBE.two });
  const sampled = createDepthTexture({ id: "tdsamp", width: PROBE.two, height: PROBE.two });
  const mapUv = tslUv();
  const shade = tslTexture(compared, mapUv).compare(PROBE.half);
  return tslVec3(shade, tslTexture(sampled, mapUv).x, extra);
};

const buildUserResourceMaterial = (
  uGain: ReturnType<typeof tslUniform<number>>,
): ReturnType<typeof createNodeMaterial> => {
  const uArr = tslUniformArray([PROBE.quarter, PROBE.half, PROBE.high, PROBE.one], "float");
  const tex2d = texture2D({ id: "t2d", width: PROBE.two, height: PROBE.two });
  const texArr = dataArrayTexture({
    id: "tarr",
    width: PROBE.two,
    height: PROBE.two,
    depth: PROBE.two,
  });
  const texCube = cubeTexture({ id: "tcube", width: PROBE.two, height: PROBE.two });
  const mat = createNodeMaterial({ id: "wave2-user-res", toneMapped: false, fog: false });
  mat.positionNode = tslPositionLocal().add(tslAttribute("aOffset", "vec3"));
  mat.colorNode = tslTexture(tex2d)
    .xyz.add(tslTexture(texArr).depth(PROBE.zero).xyz)
    .add(tslCubeTexture(texCube).xyz)
    .add(readDepths(uArr.element(PROBE.one)))
    .add(tslVarying(tslAttribute("aTint", "vec3").mul(uGain), "vCustomTint"))
    .add(tslVec3(tslScreenUV(), tslScreenSize().x))
    .add(tslNormalView());
  return mat;
};

const verifyUserResourcesAndPacking = (): boolean => {
  const uGain = tslUniform<number>(PROBE.twoHalf, "float");
  const mat = buildUserResourceMaterial(uGain);
  const compiled = compileMaterialShaders({ material: mat, toneMapping: "none" });
  uGain.value = PROBE.threeHalf;
  return (
    validateShaderPair(compiled) &&
    compiled.userUniforms.length === PROBE.two &&
    compiled.userTextures.length === PROBE.five &&
    checkUserResPackedValues(compiled) &&
    EffString.includes("var outColor = vec4<f32>(litColor, outAlpha);")(compiled.fragmentWgsl) &&
    EffString.includes("vec4 outColor = vec4(litColor, outAlpha);")(compiled.fragmentGlsl) &&
    EffString.includes("_sampleDepth_")(compiled.fragmentWgsl) &&
    EffString.includes("uMaterial.uResolution.xy")(compiled.fragmentWgsl) &&
    EffString.includes("uResolution")(compiled.fragmentGlsl) &&
    EffString.includes("vLocalPos")(compiled.fragmentWgsl) &&
    EffString.includes("uMaterial.uViewMatrix")(compiled.fragmentWgsl)
  );
};

const hasStorageTextureBinding = (
  textures: ReturnType<typeof compileMaterialShaders>["userTextures"],
): boolean => {
  for (const item of textures) {
    if (item.kind === "storage") {
      return true;
    }
  }
  return false;
};

const verifyStorageTextureAndFullscreen = (): boolean => {
  const storeTex = tslStorageTexture(
    texture2D({ id: "tstore", width: PROBE.four, height: PROBE.four }),
    "rgba16float",
  );
  const storeMat = createNodeMaterial({ id: "store-mat", toneMapped: false, fog: false });
  const storeFn = tslFn(() => {
    storeTex.store(
      tslUVec2(PROBE.zero, PROBE.zero),
      tslVec4(PROBE.one, PROBE.half, PROBE.quarter, PROBE.one),
    );
    return tslVec3(tslFloat(storeTex.size().x), PROBE.zero, PROBE.zero);
  });
  storeMat.colorNode = storeFn();
  const storeCompiled = compileMaterialShaders({ material: storeMat });
  const fsMat = createNodeMaterial({ id: "fs-mat", toneMapped: false, fog: false });
  fsMat.outputNode = tslVec4(tslVec2(tslScreenUV()), PROBE.half, PROBE.one);
  const fsCompiled = compileMaterialShaders({ material: fsMat, fullscreenQuad: true });
  return (
    validateWgslClean(storeCompiled.vertexWgsl) &&
    validateWgslClean(storeCompiled.fragmentWgsl) &&
    hasStorageTextureBinding(storeCompiled.userTextures) &&
    validateShaderPair(fsCompiled, false) &&
    EffString.includes("@builtin(vertex_index)")(fsCompiled.vertexWgsl) &&
    EffString.includes("gl_VertexID")(fsCompiled.vertexGlsl)
  );
};

const verifyDistinctSetupKeys = (): boolean => {
  const matA = createNodeMaterial({ id: "setup-a" });
  matA.setupPosition = (): ReturnType<typeof tslVec3> => tslVec3(tslPositionLocal().add(PROBE.one));
  matA.setupFog = (_ctx, inp): typeof inp => inp;
  const matB = createNodeMaterial({ id: "setup-b" });
  matB.setupPosition = (): ReturnType<typeof tslVec3> => tslVec3(tslPositionLocal().add(PROBE.two));
  matB.setupFog = (): ReturnType<typeof tslVec4> =>
    tslVec4(PROBE.zero, PROBE.zero, PROBE.zero, PROBE.one);
  return computeMaterialHooksKey(matA) !== computeMaterialHooksKey(matB);
};

const verifyHookKeysAndExports = (): boolean => {
  const caster = createDirectionalShadowCaster({
    id: "sun",
    mapSize: { width: PROBE.sizeSmall, height: PROBE.sizeSmall },
  });
  const shadowMatrix = computeLightShadowMatrix(caster);
  const canvasTarget = createCanvasTarget(
    { width: PROBE.sizeSmall, height: PROBE.sizeSmall, getContext: () => Option.none() },
    { width: PROBE.sizeSmall, height: PROBE.sizeSmall, pixelRatio: PROBE.one },
  );
  const prewarm = createPrewarmController();
  return (
    verifyDistinctSetupKeys() &&
    Math.abs(shadowMatrix[PROBE.twelve] - PROBE.half) < PROBE.eps &&
    canvasTarget.width === PROBE.sizeSmall &&
    !prewarm.isPrewarming()
  );
};

const verifyLayoutAndStandardFallback = (): boolean => {
  const { extras } = extractVertexLayoutSchema(buildGeometryWithExtraAttrs());
  const [inst, skinIdx] = extras;
  const stdCompiled = compileMaterialShaders({
    material: standardMaterial({ id: "plain-std" }),
    toneMapping: "agx",
  });
  return (
    Predicate.isNotUndefined(skinIdx) &&
    Predicate.isNotUndefined(inst) &&
    extras.length === PROBE.three &&
    skinIdx.name === "skinIndex" &&
    skinIdx.gpuFormat === "uint32x4" &&
    skinIdx.wgslType === "vec4<u32>" &&
    skinIdx.glslType === "uvec4" &&
    skinIdx.isInteger &&
    inst.name === "aInstance" &&
    inst.stepMode === "instance" &&
    validateShaderPair(stdCompiled) &&
    stdCompiled.onObjectUpdates.length === PROBE.zero
  );
};

const checkNamedBool = (
  observations: readonly Observation[],
  key: string,
  expected: boolean,
): Verdict => {
  let actual: unknown = false;
  for (const item of observations) {
    if (item.checkpoint === key) {
      actual = item.value;
    }
  }
  if (!Predicate.isBoolean(actual) || actual !== expected) {
    return Option.fromUndefinedOr(differs(key, key, actual, expected)).pipe(
      Option.getOrElse(() => pass),
    );
  }
  return pass;
};

/** @hime5 effect-three.test.wave2-shaders.check-keys */
const SHADER_CHECK_KEYS = [
  "hookedOk",
  "userResOk",
  "storageFsOk",
  "keysShadowOk",
  "layoutFallbackOk",
] as const;

type ShaderCheckKey = (typeof SHADER_CHECK_KEYS)[number];

const checkAllShaderObs = (
  observations: readonly Observation[],
  expected: Readonly<Record<ShaderCheckKey, boolean>>,
): Verdict => {
  for (const key of SHADER_CHECK_KEYS) {
    const verdict = checkNamedBool(observations, key, expected[key]);
    if (verdict !== pass) {
      return verdict;
    }
  }
  return pass;
};

oracleProperty({
  id: "effect-three.renderer.wave2-shaders-validate-wgsl",
  owns: [
    "src/renderer/material-program/material-shaders.ts#compileMaterialShaders",
    "src/renderer/material-program/material-shadow-shaders.ts#compileShadowMaterialShaders",
    "src/renderer/scene-input/vertex-layout.ts#extractVertexLayoutSchema",
  ],
  law: {
    statement: AUTHORITY,
    authority: AUTHORITY,
    limits:
      "Wave 2b TSL hooks, user bindings, instancing, shadows, fullscreen quads, and HDR mode.",
  },
  histories: MODES,
  model: () => ({
    hookedOk: true,
    userResOk: true,
    storageFsOk: true,
    keysShadowOk: true,
    layoutFallbackOk: true,
  }),
  driver: (mode, observe) => {
    observe("hookedOk", verifyHookedAndShadowShaders(mode));
    observe("userResOk", verifyUserResourcesAndPacking());
    observe("storageFsOk", verifyStorageTextureAndFullscreen());
    observe("keysShadowOk", verifyHookKeysAndExports());
    observe("layoutFallbackOk", verifyLayoutAndStandardFallback());
  },
  check: (_mode, observations, expected) => checkAllShaderObs(observations, expected),
});
