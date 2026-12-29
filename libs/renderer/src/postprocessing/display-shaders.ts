import { ONE, ZERO } from "@effect-three/core/numbers";
import { createNodeMaterial } from "@effect-three/shading/materials";
import {
  compileGlsl300,
  compileWgsl,
  shaderProgram,
  tslDot,
  tslExpr,
  tslFloat,
  tslUniform,
  tslUv,
  tslVec2,
  tslVec3,
  tslVec4,
  vec4Node,
} from "@effect-three/tsl/tsl";
import type { tslTexture } from "@effect-three/tsl/tsl";
import {
  Array as EffArray,
  Effect,
  Fiber,
  Number as EffNumber,
  Option,
  Predicate,
  Record as EffRecord,
} from "effect";

import type {
  MaterialInput,
  NodeMaterialHandle,
  RendererHostLike,
  SceneGraphInput,
  TextureColorSpace,
  ToneMappingKind,
} from "#/types.ts";

type TslVec3Expr = ReturnType<typeof tslVec3>;
type TslVec4Expr = ReturnType<typeof tslVec4>;
type TslTexHandle = ReturnType<typeof tslTexture>;
type TslFloatUniform = ReturnType<typeof tslUniform<number>>;
/** @hime5 effect-three.post.display-shaders.tone-tsl-fn */
type ToneTslFn = (rgb: TslVec3Expr, uExposure: TslFloatUniform) => TslVec3Expr;

/** @hime5 effect-three.post.display-shaders.max-gtao-samples */
const MAX_GTAO_SAMPLES = 32;

/** @hime5 effect-three.post.display-shaders.tsl-nums */
const SHADER_NUM = {
  lumaR: 0.2126,
  lumaG: 0.7152,
  lumaB: 0.0722,
  minDenom: 0.0001,
  minSrgb: 0.000001,
  invGamma: 0.45454545454545453,
  minRadius: 0.05,
  spreadScale: 0.004,
  centerWeight: 0.28,
  tapWeight: 0.18,
  cineonBias: 0.004,
  cineonA: 6.2,
  cineonB: 0.5,
  cineonC: 1.7,
  cineonD: 0.06,
  cineonPow: 2.2,
  acesA: 2.51,
  acesB: 0.03,
  acesC: 2.43,
  acesD: 0.59,
  acesE: 0.14,
  neutralStart: 0.76,
  neutralDelta: 0.24,
  neutralDesat: 0.15,
} as const;

/** @hime5 effect-three.post.display-shaders.bloom-offsets */
const BLOOM_TAPS: readonly (readonly [number, number])[] = [
  [ONE, ZERO],
  [-ONE, ZERO],
  [ZERO, ONE],
  [ZERO, -ONE],
];

/** @hime5 effect-three.post.display-shaders.gtao-params */
export interface GtaoShaderParams {
  readonly radius: number;
  readonly thickness: number;
  readonly distanceExponent: number;
  readonly scale: number;
  readonly samples: number;
  readonly temporalBlend: number;
}

/** @hime5 effect-three.post.display-shaders.bloom-params */
export interface BloomShaderParams {
  readonly strength: number;
  readonly radius: number;
  readonly threshold: number;
}

const fmtFloat = (val: number): string => {
  if (Number.isInteger(val)) {
    return `${String(val)}.0`;
  }
  return String(val);
};

/** @hime5 effect-three.post.display-shaders.wgsl-tone-table */
const WGSL_TONE_BODIES: Readonly<Record<ToneMappingKind, string>> = {
  none: "  return clamp(rgb, vec3<f32>(0.0), vec3<f32>(1.0));",
  linear: "  return clamp(rgb * exposure, vec3<f32>(0.0), vec3<f32>(1.0));",
  reinhard:
    "  let s = rgb * exposure; return clamp(s / (vec3<f32>(1.0) + s), vec3<f32>(0.0), vec3<f32>(1.0));",
  cineon:
    "  let x = max(vec3<f32>(0.0), rgb * exposure - vec3<f32>(0.004)); return pow((x * (6.2 * x + vec3<f32>(0.5))) / (x * (6.2 * x + vec3<f32>(1.7)) + vec3<f32>(0.06)), vec3<f32>(2.2));",
  "aces-filmic":
    "  let s = rgb * exposure; return clamp((s * (2.51 * s + vec3<f32>(0.03))) / (s * (2.43 * s + vec3<f32>(0.59)) + vec3<f32>(0.14)), vec3<f32>(0.0), vec3<f32>(1.0));",
  agx: "  let s = rgb * exposure; return clamp((s * (2.51 * s + vec3<f32>(0.03))) / (s * (2.43 * s + vec3<f32>(0.59)) + vec3<f32>(0.14)), vec3<f32>(0.0), vec3<f32>(1.0));",
  neutral:
    "  let s = rgb * exposure; let peak = max(s.x, max(s.y, s.z)); if (peak < 0.76) { return clamp(s, vec3<f32>(0.0), vec3<f32>(1.0)); } let d = 1.0 - 0.76; let np = 1.0 - (d * d) / (peak + d - 0.76); return clamp(mix(s * (np / peak), vec3<f32>(np), 1.0 - 1.0 / (0.15 * (peak - np) + 1.0)), vec3<f32>(0.0), vec3<f32>(1.0));",
};

/** @hime5 effect-three.post.display-shaders.glsl-tone-table */
const GLSL_TONE_BODIES: Readonly<Record<ToneMappingKind, string>> = {
  none: "  return clamp(rgb, 0.0, 1.0);",
  linear: "  return clamp(rgb * exposure, 0.0, 1.0);",
  reinhard: "  vec3 s = rgb * exposure; return clamp(s / (vec3(1.0) + s), 0.0, 1.0);",
  cineon:
    "  vec3 x = max(vec3(0.0), rgb * exposure - vec3(0.004)); return pow((x * (6.2 * x + vec3(0.5))) / (x * (6.2 * x + vec3(1.7)) + vec3(0.06)), vec3(2.2));",
  "aces-filmic":
    "  vec3 s = rgb * exposure; return clamp((s * (2.51 * s + vec3(0.03))) / (s * (2.43 * s + vec3(0.59)) + vec3(0.14)), 0.0, 1.0);",
  agx: "  vec3 s = rgb * exposure; return clamp((s * (2.51 * s + vec3(0.03))) / (s * (2.43 * s + vec3(0.59)) + vec3(0.14)), 0.0, 1.0);",
  neutral:
    "  vec3 s = rgb * exposure; float peak = max(s.r, max(s.g, s.b)); if (peak < 0.76) { return clamp(s, 0.0, 1.0); } float d = 1.0 - 0.76; float np = 1.0 - (d * d) / (peak + d - 0.76); return clamp(mix(s * (np / peak), vec3(np), 1.0 - 1.0 / (0.15 * (peak - np) + 1.0)), 0.0, 1.0);",
};

export const compileRenderOutputWgsl = (
  toneMapping: ToneMappingKind,
  colorSpace: TextureColorSpace,
): string => {
  let encodeLine = "  let outRgb = mapped;";
  if (colorSpace === "srgb") {
    encodeLine =
      "  let outRgb = pow(clamp(mapped, vec3<f32>(0.0), vec3<f32>(1.0)), vec3<f32>(1.0 / 2.2));";
  }
  return `@group(0) @binding(0) var uColorTex: texture_2d<f32>;\n@group(0) @binding(1) var uColorSampler: sampler;\n@group(0) @binding(2) var<uniform> uExposure: f32;\nfn toneMapOut(rgb: vec3<f32>, exposure: f32) -> vec3<f32> {\n${WGSL_TONE_BODIES[toneMapping]}\n}\n@fragment fn main(@location(0) vUv: vec2<f32>) -> @location(0) vec4<f32> {\n  let src = textureSample(uColorTex, uColorSampler, vUv);\n  let mapped = toneMapOut(src.xyz, uExposure);\n${encodeLine}\n  let luma = dot(outRgb, vec3<f32>(0.2126, 0.7152, 0.0722));\n  return vec4<f32>(outRgb, luma);\n}`;
};

export const compileRenderOutputGlsl = (
  toneMapping: ToneMappingKind,
  colorSpace: TextureColorSpace,
): string => {
  let encodeLine = "  vec3 outRgb = mapped;";
  if (colorSpace === "srgb") {
    encodeLine = "  vec3 outRgb = pow(clamp(mapped, 0.0, 1.0), vec3(1.0 / 2.2));";
  }
  return `#version 300 es\nprecision highp float;\nin vec2 vUv;\nuniform sampler2D uColorTex;\nuniform float uExposure;\nlayout(location = 0) out vec4 fragColor;\nvec3 toneMapOut(vec3 rgb, float exposure) {\n${GLSL_TONE_BODIES[toneMapping]}\n}\nvoid main() {\n  vec4 src = texture(uColorTex, vUv);\n  vec3 mapped = toneMapOut(src.rgb, uExposure);\n${encodeLine}\n  float luma = dot(outRgb, vec3(0.2126, 0.7152, 0.0722));\n  fragColor = vec4(outRgb, luma);\n}`;
};

const clampGtaoSamples = (samples: number): number =>
  EffNumber.clamp(Math.trunc(samples), { minimum: ONE, maximum: MAX_GTAO_SAMPLES });

export const compileGtaoWgsl = (params: GtaoShaderParams): string => {
  const count = clampGtaoSamples(params.samples);
  return `@group(0) @binding(0) var uDepthTex: texture_2d<f32>;\n@group(0) @binding(1) var uNormalTex: texture_2d<f32>;\n@group(0) @binding(2) var uGtaoSampler: sampler;\n@fragment fn main(@location(0) vUv: vec2<f32>) -> @location(0) vec4<f32> {\n  let centerDepth = textureSample(uDepthTex, uGtaoSampler, vUv).x;\n  let normal = normalize(textureSample(uNormalTex, uGtaoSampler, vUv).xyz * 2.0 - vec3<f32>(1.0));\n  let radius = ${fmtFloat(params.radius)} * 0.002;\n  let thickness = max(${fmtFloat(params.thickness)}, 0.001);\n  let distExp = ${fmtFloat(params.distanceExponent)};\n  let scale = ${fmtFloat(params.scale)};\n  var occ = 0.0;\n  for (var idx: i32 = 0i; idx < ${String(count)}i; idx = idx + 1i) {\n    let angle = (f32(idx) / ${fmtFloat(count)}) * 6.2831853;\n    let dir = vec2<f32>(cos(angle), sin(angle));\n    let tapDepth = textureSample(uDepthTex, uGtaoSampler, vUv + dir * radius).x;\n    let delta = centerDepth - tapDepth;\n    let rangeFalloff = pow(clamp(1.0 - abs(delta) / thickness, 0.0, 1.0), distExp);\n    let horizon = max(0.0, delta * 8.0 + dot(normal.xy, dir) * 0.15);\n    occ = occ + clamp(horizon, 0.0, 1.0) * rangeFalloff;\n  }\n  let aoVal = clamp(1.0 - (occ / ${fmtFloat(count)}) * scale, 0.0, 1.0);\n  return vec4<f32>(aoVal, aoVal, aoVal, 1.0);\n}`;
};

export const compileGtaoGlsl = (params: GtaoShaderParams): string => {
  const count = clampGtaoSamples(params.samples);
  return `#version 300 es\nprecision highp float;\nin vec2 vUv;\nuniform sampler2D uDepthTex;\nuniform sampler2D uNormalTex;\nlayout(location = 0) out vec4 fragColor;\nvoid main() {\n  float centerDepth = texture(uDepthTex, vUv).r;\n  vec3 normal = normalize(texture(uNormalTex, vUv).rgb * 2.0 - vec3(1.0));\n  float radius = ${fmtFloat(params.radius)} * 0.002;\n  float thickness = max(${fmtFloat(params.thickness)}, 0.001);\n  float distExp = ${fmtFloat(params.distanceExponent)};\n  float scale = ${fmtFloat(params.scale)};\n  float occ = 0.0;\n  for (int idx = 0; idx < ${String(count)}; idx++) {\n    float angle = (float(idx) / ${fmtFloat(count)}) * 6.2831853;\n    vec2 dir = vec2(cos(angle), sin(angle));\n    float tapDepth = texture(uDepthTex, vUv + dir * radius).r;\n    float delta = centerDepth - tapDepth;\n    float rangeFalloff = pow(clamp(1.0 - abs(delta) / thickness, 0.0, 1.0), distExp);\n    float horizon = max(0.0, delta * 8.0 + dot(normal.xy, dir) * 0.15);\n    occ += clamp(horizon, 0.0, 1.0) * rangeFalloff;\n  }\n  float aoVal = clamp(1.0 - (occ / ${fmtFloat(count)}) * scale, 0.0, 1.0);\n  fragColor = vec4(aoVal, aoVal, aoVal, 1.0);\n}`;
};

export const compileBloomDisplayWgsl = (params: BloomShaderParams): string =>
  `@group(0) @binding(0) var uBloomTex: texture_2d<f32>;\n@group(0) @binding(1) var uBloomSampler: sampler;\nfn extractBright(rgb: vec3<f32>, thresh: f32) -> vec3<f32> {\n  let luma = dot(rgb, vec3<f32>(0.2126, 0.7152, 0.0722));\n  let knee = max(0.0, luma - thresh);\n  return rgb * (knee / max(luma, 0.0001));\n}\n@fragment fn main(@location(0) vUv: vec2<f32>) -> @location(0) vec4<f32> {\n  let thresh = ${fmtFloat(params.threshold)};\n  let spread = max(${fmtFloat(params.radius)}, 0.05) * 0.004;\n  let gain = ${fmtFloat(params.strength)};\n  let center = textureSample(uBloomTex, uBloomSampler, vUv);\n  var glow = extractBright(center.xyz, thresh) * 0.28;\n  glow = glow + extractBright(textureSample(uBloomTex, uBloomSampler, vUv + vec2<f32>(spread, 0.0)).xyz, thresh) * 0.18;\n  glow = glow + extractBright(textureSample(uBloomTex, uBloomSampler, vUv - vec2<f32>(spread, 0.0)).xyz, thresh) * 0.18;\n  glow = glow + extractBright(textureSample(uBloomTex, uBloomSampler, vUv + vec2<f32>(0.0, spread)).xyz, thresh) * 0.18;\n  glow = glow + extractBright(textureSample(uBloomTex, uBloomSampler, vUv - vec2<f32>(0.0, spread)).xyz, thresh) * 0.18;\n  return vec4<f32>(glow * gain, center.w);\n}`;

export const compileBloomDisplayGlsl = (params: BloomShaderParams): string =>
  `#version 300 es\nprecision highp float;\nin vec2 vUv;\nuniform sampler2D uBloomTex;\nlayout(location = 0) out vec4 fragColor;\nvec3 extractBright(vec3 rgb, float thresh) {\n  float luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722));\n  float knee = max(0.0, luma - thresh);\n  return rgb * (knee / max(luma, 0.0001));\n}\nvoid main() {\n  float thresh = ${fmtFloat(params.threshold)};\n  float spread = max(${fmtFloat(params.radius)}, 0.05) * 0.004;\n  float gain = ${fmtFloat(params.strength)};\n  vec4 center = texture(uBloomTex, vUv);\n  vec3 glow = extractBright(center.rgb, thresh) * 0.28;\n  glow += extractBright(texture(uBloomTex, vUv + vec2(spread, 0.0)).rgb, thresh) * 0.18;\n  glow += extractBright(texture(uBloomTex, vUv - vec2(spread, 0.0)).rgb, thresh) * 0.18;\n  glow += extractBright(texture(uBloomTex, vUv + vec2(0.0, spread)).rgb, thresh) * 0.18;\n  glow += extractBright(texture(uBloomTex, vUv - vec2(0.0, spread)).rgb, thresh) * 0.18;\n  fragColor = vec4(glow * gain, center.a);\n}`;

export const compileFxaaDisplayWgsl = (): string =>
  "@group(0) @binding(0) var uFxaaTex: texture_2d<f32>;\n@group(0) @binding(1) var uFxaaSampler: sampler;\nfn fxaaLuma(rgb: vec3<f32>) -> f32 { return dot(rgb, vec3<f32>(0.2126, 0.7152, 0.0722)); }\n@fragment fn main(@location(0) vUv: vec2<f32>) -> @location(0) vec4<f32> {\n  let stepUv = vec2<f32>(0.001, 0.001);\n  let colM = textureSample(uFxaaTex, uFxaaSampler, vUv);\n  let lumaM = fxaaLuma(colM.xyz);\n  let lumaNW = fxaaLuma(textureSample(uFxaaTex, uFxaaSampler, vUv + vec2<f32>(-stepUv.x, -stepUv.y)).xyz);\n  let lumaNE = fxaaLuma(textureSample(uFxaaTex, uFxaaSampler, vUv + vec2<f32>(stepUv.x, -stepUv.y)).xyz);\n  let lumaSW = fxaaLuma(textureSample(uFxaaTex, uFxaaSampler, vUv + vec2<f32>(-stepUv.x, stepUv.y)).xyz);\n  let lumaSE = fxaaLuma(textureSample(uFxaaTex, uFxaaSampler, vUv + vec2<f32>(stepUv.x, stepUv.y)).xyz);\n  let lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));\n  let lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));\n  let dir = vec2<f32>(-((lumaNW + lumaNE) - (lumaSW + lumaSE)), (lumaNW + lumaSW) - (lumaNE + lumaSE));\n  let dirScale = 1.0 / (min(abs(dir.x), abs(dir.y)) + max((lumaNW + lumaNE + lumaSW + lumaSE) * 0.03125, 0.0078125));\n  let clampedDir = clamp(dir * dirScale, vec2<f32>(-8.0), vec2<f32>(8.0)) * stepUv;\n  let tapA = textureSample(uFxaaTex, uFxaaSampler, vUv + clampedDir * (1.0 / 3.0 - 0.5)).xyz;\n  let tapB = textureSample(uFxaaTex, uFxaaSampler, vUv + clampedDir * (2.0 / 3.0 - 0.5)).xyz;\n  let useAa = (lumaMax - lumaMin) >= max(0.0312, lumaMax * 0.125);\n  return vec4<f32>(select(colM.xyz, (tapA + tapB) * 0.5, useAa), colM.w);\n}";

export const compileFxaaDisplayGlsl = (): string =>
  "#version 300 es\nprecision highp float;\nin vec2 vUv;\nuniform sampler2D uFxaaTex;\nlayout(location = 0) out vec4 fragColor;\nfloat fxaaLuma(vec3 rgb) { return dot(rgb, vec3(0.2126, 0.7152, 0.0722)); }\nvoid main() {\n  vec2 stepUv = vec2(0.001, 0.001);\n  vec4 colM = texture(uFxaaTex, vUv);\n  float lumaM = fxaaLuma(colM.rgb);\n  float lumaNW = fxaaLuma(texture(uFxaaTex, vUv + vec2(-stepUv.x, -stepUv.y)).rgb);\n  float lumaNE = fxaaLuma(texture(uFxaaTex, vUv + vec2(stepUv.x, -stepUv.y)).rgb);\n  float lumaSW = fxaaLuma(texture(uFxaaTex, vUv + vec2(-stepUv.x, stepUv.y)).rgb);\n  float lumaSE = fxaaLuma(texture(uFxaaTex, vUv + vec2(stepUv.x, stepUv.y)).rgb);\n  float lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));\n  float lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));\n  vec2 dir = vec2(-((lumaNW + lumaNE) - (lumaSW + lumaSE)), (lumaNW + lumaSW) - (lumaNE + lumaSE));\n  float dirScale = 1.0 / (min(abs(dir.x), abs(dir.y)) + max((lumaNW + lumaNE + lumaSW + lumaSE) * 0.03125, 0.0078125));\n  vec2 clampedDir = clamp(dir * dirScale, vec2(-8.0), vec2(8.0)) * stepUv;\n  vec3 tapA = texture(uFxaaTex, vUv + clampedDir * (1.0 / 3.0 - 0.5)).rgb;\n  vec3 tapB = texture(uFxaaTex, vUv + clampedDir * (2.0 / 3.0 - 0.5)).rgb;\n  bool useAa = (lumaMax - lumaMin) >= max(0.0312, lumaMax * 0.125);\n  fragColor = vec4(useAa ? (tapA + tapB) * 0.5 : colM.rgb, colM.a);\n}";

const isTslTexHandle = (val: unknown): val is TslTexHandle =>
  Predicate.isObject(val) &&
  "textureName" in val &&
  Predicate.isString(val["textureName"]) &&
  "sample" in val &&
  Predicate.isFunction(val["sample"]);

const isTexNodeProvider = (val: unknown): val is Readonly<{ getTextureNode: () => unknown }> =>
  Predicate.isObject(val) && "getTextureNode" in val && Predicate.isFunction(val["getTextureNode"]);

export const resolveSampleableTexture = (input: unknown): Option.Option<TslTexHandle> => {
  if (isTslTexHandle(input)) {
    return Option.some(input);
  }
  if (isTexNodeProvider(input)) {
    const provided = input.getTextureNode();
    if (isTslTexHandle(provided)) {
      return Option.some(provided);
    }
  }
  return Option.none();
};

const isTypedAstInput = (
  val: unknown,
): val is Readonly<{ type: string; ast: TslVec4Expr["ast"] }> =>
  Predicate.isObject(val) &&
  "type" in val &&
  Predicate.isString(val["type"]) &&
  "ast" in val &&
  Predicate.isObject(val["ast"]) &&
  "op" in val["ast"];

export const resolveVec4TslExpr = (input: unknown): TslVec4Expr => {
  if (!isTypedAstInput(input)) {
    return tslVec4(ONE, ONE, ONE, ONE);
  }
  if (input.type === "vec4") {
    return tslExpr({ type: "vec4", ast: input.ast });
  }
  if (input.type === "vec3") {
    return tslVec4(tslExpr({ type: "vec3", ast: input.ast }), ONE);
  }
  if (input.type === "float") {
    const scalar = tslExpr({ type: "float", ast: input.ast });
    return tslVec4(scalar, scalar, scalar, ONE);
  }
  return tslVec4(ONE, ONE, ONE, ONE);
};

const extractBrightTsl = (rgb: TslVec3Expr, threshold: TslFloatUniform): TslVec3Expr => {
  const luma = tslDot(rgb, tslVec3(SHADER_NUM.lumaR, SHADER_NUM.lumaG, SHADER_NUM.lumaB));
  const knee = luma.sub(threshold).max(ZERO);
  const weight = knee.div(luma.max(SHADER_NUM.minDenom));
  return tslVec3(rgb.mul(weight));
};

const sumBloomCrossTaps = (
  tex: TslTexHandle,
  spec: Readonly<{
    uv: ReturnType<typeof tslUv>;
    spread: ReturnType<typeof tslFloat>;
    threshold: TslFloatUniform;
  }>,
  centerRgb: TslVec3Expr,
): TslVec3Expr => {
  const centerBright = extractBrightTsl(centerRgb, spec.threshold);
  let glow = tslVec3(centerBright.mul(SHADER_NUM.centerWeight));
  for (const [dx, dy] of BLOOM_TAPS) {
    const tapUv = spec.uv.add(tslVec2(dx, dy).mul(spec.spread));
    const tap = extractBrightTsl(tslVec3(tex.sample(tapUv).xyz), spec.threshold);
    glow = tslVec3(glow.add(tap.mul(SHADER_NUM.tapWeight)));
  }
  return glow;
};

export const buildBloomTslExpr = (
  input: unknown,
  uniforms: Readonly<{
    uStrength: TslFloatUniform;
    uRadius: TslFloatUniform;
    uThreshold: TslFloatUniform;
  }>,
): TslVec4Expr => {
  const texOpt = resolveSampleableTexture(input);
  if (Option.isNone(texOpt)) {
    const center = resolveVec4TslExpr(input);
    const bright = extractBrightTsl(tslVec3(center.xyz), uniforms.uThreshold);
    return tslVec4(bright.mul(uniforms.uStrength), center.ww);
  }
  const uv = tslUv();
  const center = texOpt.value.sample(uv);
  const spread = tslFloat(uniforms.uRadius.max(SHADER_NUM.minRadius).mul(SHADER_NUM.spreadScale));
  const glow = sumBloomCrossTaps(
    texOpt.value,
    { uv, spread, threshold: uniforms.uThreshold },
    tslVec3(center.xyz),
  );
  return tslVec4(glow.mul(uniforms.uStrength), center.ww);
};

const applyNeutralToneTsl: ToneTslFn = (rgb, uExposure) => {
  const scaled = tslVec3(rgb.mul(uExposure));
  const peak = scaled.x.max(scaled.y.max(scaled.zz));
  const deltaSq = SHADER_NUM.neutralDelta * SHADER_NUM.neutralDelta;
  const denom = peak
    .add(SHADER_NUM.neutralDelta - SHADER_NUM.neutralStart)
    .max(SHADER_NUM.minDenom);
  const newPeak = tslFloat(ONE).sub(tslFloat(deltaSq).div(denom));
  const desat = tslFloat(ONE).sub(
    tslFloat(ONE).div(peak.sub(newPeak).mul(SHADER_NUM.neutralDesat).add(ONE)),
  );
  const comp = scaled
    .mul(newPeak.div(peak.max(SHADER_NUM.minDenom)))
    .mix(tslVec3(newPeak, newPeak, newPeak), desat);
  return tslVec3(peak.lessThan(SHADER_NUM.neutralStart).select(scaled, comp)).clamp(ZERO, ONE);
};

const applyAcesToneTsl: ToneTslFn = (rgb, uExposure) => {
  const scaled = tslVec3(rgb.mul(uExposure));
  const num = scaled.mul(scaled.mul(SHADER_NUM.acesA).add(SHADER_NUM.acesB));
  const den = scaled.mul(scaled.mul(SHADER_NUM.acesC).add(SHADER_NUM.acesD)).add(SHADER_NUM.acesE);
  return tslVec3(num.div(den)).clamp(ZERO, ONE);
};

const applyCineonToneTsl: ToneTslFn = (rgb, uExposure) => {
  const shifted = tslVec3(rgb.mul(uExposure).sub(SHADER_NUM.cineonBias).max(ZERO));
  const num = shifted.mul(shifted.mul(SHADER_NUM.cineonA).add(SHADER_NUM.cineonB));
  const den = shifted
    .mul(shifted.mul(SHADER_NUM.cineonA).add(SHADER_NUM.cineonC))
    .add(SHADER_NUM.cineonD);
  return tslVec3(num.div(den).max(SHADER_NUM.minSrgb).pow(SHADER_NUM.cineonPow));
};

/** @hime5 effect-three.post.display-shaders.tone-tsl-map */
const TONE_TSL_DISPATCH: Readonly<Record<ToneMappingKind, ToneTslFn>> = {
  none: (rgb) => rgb.clamp(ZERO, ONE),
  linear: (rgb, uExposure) => tslVec3(rgb.mul(uExposure)).clamp(ZERO, ONE),
  reinhard: (rgb, uExposure) => {
    const scaled = tslVec3(rgb.mul(uExposure));
    return tslVec3(scaled.div(scaled.add(ONE))).clamp(ZERO, ONE);
  },
  cineon: applyCineonToneTsl,
  "aces-filmic": applyAcesToneTsl,
  agx: applyAcesToneTsl,
  neutral: applyNeutralToneTsl,
};

const buildRenderOutputTslExpr = (
  input: unknown,
  spec: Readonly<{
    toneMapping: ToneMappingKind;
    colorSpace: TextureColorSpace;
    uExposure: TslFloatUniform;
  }>,
): TslVec4Expr => {
  const src = resolveVec4TslExpr(input);
  const mapped = TONE_TSL_DISPATCH[spec.toneMapping](tslVec3(src.xyz), spec.uExposure);
  if (spec.colorSpace === "srgb") {
    const encoded = tslVec3(mapped.max(SHADER_NUM.minSrgb).pow(SHADER_NUM.invGamma));
    return tslVec4(encoded, ONE);
  }
  return tslVec4(mapped, ONE);
};

export const createRenderOutputMatCache = (
  id: string,
  color: unknown,
  initial: Readonly<{ toneMapping: ToneMappingKind; colorSpace: TextureColorSpace }>,
): Readonly<{
  resolve: (mode: ToneMappingKind, space: TextureColorSpace) => NodeMaterialHandle;
  disposeCurrent: () => void;
}> => {
  const uExposure = tslUniform(ONE, "float", "uOutExposure");
  const makeMat = (mode: ToneMappingKind, space: TextureColorSpace): NodeMaterialHandle =>
    createNodeMaterial({
      id: `${id}-${mode}-${space}`,
      outputNode: buildRenderOutputTslExpr(color, {
        toneMapping: mode,
        colorSpace: space,
        uExposure,
      }),
      toneMapped: false,
      depthTest: false,
      depthWrite: false,
    });
  let activeMode = initial.toneMapping;
  let activeSpace = initial.colorSpace;
  let quadMat = makeMat(activeMode, activeSpace);
  return {
    resolve: (mode, space): NodeMaterialHandle => {
      if (mode !== activeMode || space !== activeSpace) {
        quadMat.dispose();
        activeMode = mode;
        activeSpace = space;
        quadMat = makeMat(activeMode, activeSpace);
      }
      return quadMat;
    },
    disposeCurrent: (): void => {
      quadMat.dispose();
    },
  };
};

/** @hime5 effect-three.post.display-shaders.rgba-tuple */
type RgbaTuple = readonly [number, number, number, number];

const readMatRgba = (raw: unknown): Option.Option<RgbaTuple> => {
  if (!Predicate.isObject(raw) || !Predicate.isObject(raw["color"])) {
    return Option.none();
  }
  const { red, green, blue } = raw["color"];
  const { opacity } = raw;
  if (
    Predicate.isNumber(red) &&
    Predicate.isNumber(green) &&
    Predicate.isNumber(blue) &&
    Predicate.isNumber(opacity)
  ) {
    return Option.some([red, green, blue, opacity]);
  }
  return Option.none();
};

const walkSceneMats = (node: unknown, onMat: (raw: unknown) => void): void => {
  if (!Predicate.isObject(node)) {
    return;
  }
  onMat(node["material"]);
  if (EffArray.isArray(node["children"])) {
    for (const child of node["children"]) {
      walkSceneMats(child, onMat);
    }
  }
};

const collectSceneRgbas = (
  scene: SceneGraphInput,
  materials?: Readonly<Record<string, MaterialInput>>,
): readonly RgbaTuple[] => {
  const seen = new Set<unknown>();
  const out: RgbaTuple[] = [];
  const push = (raw: unknown): void => {
    const rgba = readMatRgba(raw);
    if (!seen.has(raw) && Option.isSome(rgba)) {
      seen.add(raw);
      out.push(rgba.value);
    }
  };
  if (Predicate.isNotUndefined(materials)) {
    for (const mat of EffRecord.values(materials)) {
      push(mat);
    }
  }
  walkSceneMats(scene, push);
  if (out.length === ZERO) {
    out.push([ONE, ONE, ONE, ONE]);
  }
  return out;
};

const emitSceneMatShader = (rgba: RgbaTuple, isGlsl: boolean): string => {
  const [red, green, blue, alpha] = rgba;
  const prog = shaderProgram("fragment", vec4Node(red, green, { zz: blue, ww: alpha }), {
    varyings: [{ name: "vUv", type: "vec2", location: ZERO }],
  });
  if (isGlsl) {
    return compileGlsl300(prog);
  }
  return compileWgsl(prog);
};

export const compilePassSceneMaterials = (
  renderer: RendererHostLike,
  scene: SceneGraphInput,
  materials?: Readonly<Record<string, MaterialInput>>,
): Effect.Effect<number> =>
  Effect.gen(function* precompileAll() {
    const rgbas = collectSceneRgbas(scene, materials);
    const isGlsl = renderer.backend === "webgl2";
    for (const rgba of rgbas) {
      const fiber = yield* renderer.compileAsync(emitSceneMatShader(rgba, isGlsl));
      yield* Fiber.join(fiber);
    }
    return rgbas.length;
  });
