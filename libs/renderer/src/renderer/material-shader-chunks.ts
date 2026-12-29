import {
  EIGHT,
  FIVE,
  FOUR,
  ONE,
  SEVEN,
  SIX,
  SIXTEEN,
  THREE,
  TWELVE,
  TWO,
  ZERO,
} from "@effect-three/core/numbers";
import { Array as EffArray, Predicate } from "effect";

import type { Mat3, ToneMappingKind } from "#/types.ts";

import {
  ACES_INPUT_MAT,
  ACES_OUTPUT_MAT,
  AGX_INSET_MAT,
  AGX_OUTSET_MAT,
  REC2020_TO_SRGB,
  SRGB_TO_REC2020,
} from "./tone-mapping-matrices.ts";

/** @hime5 effect-three.renderer.material-chunks.user-uniform */
export interface UserUniformBinding {
  readonly name: string;
  readonly type: string;
  readonly readValue: () => unknown;
  readonly length?: number;
}

/** @hime5 effect-three.renderer.material-chunks.user-tex-kind */
export type UserTextureKind = "2d" | "2d-array" | "cube" | "depth-compare" | "storage";

/** @hime5 effect-three.renderer.material-chunks.user-texture */
export interface UserTextureBinding {
  readonly name: string;
  readonly kind: UserTextureKind;
  readonly binding: number;
  readonly getTexture: () => unknown;
  readonly needsSampler?: boolean;
  readonly isDepthSampled?: boolean;
  readonly storageFormat?: string;
}

const fmtFloat = (val: number): string => {
  if (Number.isInteger(val)) {
    return `${String(val)}.0`;
  }
  return String(val);
};

const wgslMat3Literal = (mat: Mat3): string => {
  const col0 = `vec3<f32>(${fmtFloat(mat[ZERO])}, ${fmtFloat(mat[ONE])}, ${fmtFloat(mat[TWO])})`;
  const col1 = `vec3<f32>(${fmtFloat(mat[THREE])}, ${fmtFloat(mat[FOUR])}, ${fmtFloat(mat[FIVE])})`;
  const col2 = `vec3<f32>(${fmtFloat(mat[SIX])}, ${fmtFloat(mat[SEVEN])}, ${fmtFloat(mat[EIGHT])})`;
  return `mat3x3<f32>(${col0}, ${col1}, ${col2})`;
};

const glslMat3Literal = (mat: Mat3): string => {
  const nums: string[] = [];
  for (const val of mat) {
    nums.push(fmtFloat(val));
  }
  return `mat3(${EffArray.join(nums, ", ")})`;
};

/** @hime5 effect-three.renderer.material-chunks.wgsl-tone-bodies */
const WGSL_TONE_BODIES: Readonly<Record<ToneMappingKind, readonly string[]>> = {
  none: ["  let unusedExp = exposure;", "  return color;"],
  linear: ["  return clamp(color * exposure, vec3<f32>(0.0), vec3<f32>(1.0));"],
  reinhard: [
    "  let scaled = color * exposure;",
    "  return clamp(scaled / (vec3<f32>(1.0) + scaled), vec3<f32>(0.0), vec3<f32>(1.0));",
  ],
  cineon: [
    "  let shifted = max(vec3<f32>(0.0), color * exposure - vec3<f32>(0.004));",
    "  let num = shifted * (6.2 * shifted + vec3<f32>(0.5));",
    "  let den = shifted * (6.2 * shifted + vec3<f32>(1.7)) + vec3<f32>(0.06);",
    "  return pow(max(vec3<f32>(0.0), num / den), vec3<f32>(2.2));",
  ],
  "aces-filmic": [
    `  let acesIn = ${wgslMat3Literal(ACES_INPUT_MAT)};`,
    `  let acesOut = ${wgslMat3Literal(ACES_OUTPUT_MAT)};`,
    "  let inp = acesIn * (color * (exposure / 0.6));",
    "  let num = inp * (inp + vec3<f32>(0.0245786)) - vec3<f32>(0.000090537);",
    "  let den = inp * (0.983729 * inp + vec3<f32>(0.432951)) + vec3<f32>(0.238081);",
    "  return clamp(acesOut * (num / den), vec3<f32>(0.0), vec3<f32>(1.0));",
  ],
  agx: [
    `  let srgbToRec = ${wgslMat3Literal(SRGB_TO_REC2020)};`,
    `  let recToSrgb = ${wgslMat3Literal(REC2020_TO_SRGB)};`,
    `  let agxIn = ${wgslMat3Literal(AGX_INSET_MAT)};`,
    `  let agxOut = ${wgslMat3Literal(AGX_OUTSET_MAT)};`,
    "  let inset = agxIn * (srgbToRec * (color * exposure));",
    "  let enc = (log2(max(inset, vec3<f32>(1e-10))) - vec3<f32>(-12.47393)) / (4.026069 - (-12.47393));",
    "  let xv = clamp(enc, vec3<f32>(0.0), vec3<f32>(1.0));",
    "  let x2 = xv * xv;",
    "  let x4 = x2 * x2;",
    "  let sig = 15.5 * x4 * x2 - 40.14 * x4 * xv + 31.96 * x4 - 6.868 * x2 * xv + 0.4298 * x2 + 0.1191 * xv - vec3<f32>(0.00232);",
    "  let lin = pow(max(vec3<f32>(0.0), agxOut * sig), vec3<f32>(2.2));",
    "  return clamp(recToSrgb * lin, vec3<f32>(0.0), vec3<f32>(1.0));",
  ],
  neutral: [
    "  let scaled = color * exposure;",
    "  let low = min(scaled.x, min(scaled.y, scaled.z));",
    "  var offset = 0.04;",
    "  if (low < 0.08) { offset = low - 6.25 * low * low; }",
    "  let shifted = scaled - vec3<f32>(offset);",
    "  let peak = max(shifted.x, max(shifted.y, shifted.z));",
    "  if (peak < 0.76) { return shifted; }",
    "  let span = 1.0 - 0.76;",
    "  let newPeak = 1.0 - (span * span) / (peak + span - 0.76);",
    "  let desat = 1.0 - 1.0 / (0.15 * (peak - newPeak) + 1.0);",
    "  let comp = shifted * (newPeak / peak);",
    "  return mix(comp, vec3<f32>(newPeak), desat);",
  ],
};

/** @hime5 effect-three.renderer.material-chunks.glsl-tone-bodies */
const GLSL_TONE_BODIES: Readonly<Record<ToneMappingKind, readonly string[]>> = {
  none: ["  return color;"],
  linear: ["  return clamp(color * exposure, 0.0, 1.0);"],
  reinhard: [
    "  vec3 scaled = color * exposure;",
    "  return clamp(scaled / (vec3(1.0) + scaled), 0.0, 1.0);",
  ],
  cineon: [
    "  vec3 shifted = max(vec3(0.0), color * exposure - vec3(0.004));",
    "  vec3 num = shifted * (6.2 * shifted + vec3(0.5));",
    "  vec3 den = shifted * (6.2 * shifted + vec3(1.7)) + vec3(0.06);",
    "  return pow(max(vec3(0.0), num / den), vec3(2.2));",
  ],
  "aces-filmic": [
    `  mat3 acesIn = ${glslMat3Literal(ACES_INPUT_MAT)};`,
    `  mat3 acesOut = ${glslMat3Literal(ACES_OUTPUT_MAT)};`,
    "  vec3 inp = acesIn * (color * (exposure / 0.6));",
    "  vec3 num = inp * (inp + vec3(0.0245786)) - vec3(0.000090537);",
    "  vec3 den = inp * (0.983729 * inp + vec3(0.432951)) + vec3(0.238081);",
    "  return clamp(acesOut * (num / den), 0.0, 1.0);",
  ],
  agx: [
    `  mat3 srgbToRec = ${glslMat3Literal(SRGB_TO_REC2020)};`,
    `  mat3 recToSrgb = ${glslMat3Literal(REC2020_TO_SRGB)};`,
    `  mat3 agxIn = ${glslMat3Literal(AGX_INSET_MAT)};`,
    `  mat3 agxOut = ${glslMat3Literal(AGX_OUTSET_MAT)};`,
    "  vec3 inset = agxIn * (srgbToRec * (color * exposure));",
    "  vec3 enc = (log2(max(inset, vec3(1e-10))) - vec3(-12.47393)) / (4.026069 - (-12.47393));",
    "  vec3 xv = clamp(enc, vec3(0.0), vec3(1.0));",
    "  vec3 x2 = xv * xv;",
    "  vec3 x4 = x2 * x2;",
    "  vec3 sig = 15.5 * x4 * x2 - 40.14 * x4 * xv + 31.96 * x4 - 6.868 * x2 * xv + 0.4298 * x2 + 0.1191 * xv - vec3(0.00232);",
    "  vec3 lin = pow(max(vec3(0.0), agxOut * sig), vec3(2.2));",
    "  return clamp(recToSrgb * lin, 0.0, 1.0);",
  ],
  neutral: [
    "  vec3 scaled = color * exposure;",
    "  float low = min(scaled.r, min(scaled.g, scaled.b));",
    "  float offset = 0.04;",
    "  if (low < 0.08) { offset = low - 6.25 * low * low; }",
    "  vec3 shifted = scaled - vec3(offset);",
    "  float peak = max(shifted.r, max(shifted.g, shifted.b));",
    "  if (peak < 0.76) { return shifted; }",
    "  float span = 1.0 - 0.76;",
    "  float newPeak = 1.0 - (span * span) / (peak + span - 0.76);",
    "  float desat = 1.0 - 1.0 / (0.15 * (peak - newPeak) + 1.0);",
    "  vec3 comp = shifted * (newPeak / peak);",
    "  return mix(comp, vec3(newPeak), desat);",
  ],
};

export const emitWgslToneAndSrgbChunk = (mode: ToneMappingKind): string =>
  EffArray.join(
    [
      "fn applyToneMap(color: vec3<f32>, exposure: f32) -> vec3<f32> {",
      ...WGSL_TONE_BODIES[mode],
      "}",
      "fn linToSrgbCh(ch: f32) -> f32 {",
      "  let cl = clamp(ch, 0.0, 1.0);",
      "  if (cl <= 0.0031308) { return cl * 12.92; }",
      "  return 1.055 * pow(cl, 1.0 / 2.4) - 0.055;",
      "}",
      "fn linearToSrgbVec(color: vec3<f32>) -> vec3<f32> {",
      "  return vec3<f32>(linToSrgbCh(color.x), linToSrgbCh(color.y), linToSrgbCh(color.z));",
      "}",
    ],
    "\n",
  );

export const emitGlslToneAndSrgbChunk = (mode: ToneMappingKind): string =>
  EffArray.join(
    [
      "vec3 applyToneMap(vec3 color, float exposure) {",
      ...GLSL_TONE_BODIES[mode],
      "}",
      "float linToSrgbCh(float ch) {",
      "  float cl = clamp(ch, 0.0, 1.0);",
      "  if (cl <= 0.0031308) { return cl * 12.92; }",
      "  return 1.055 * pow(cl, 1.0 / 2.4) - 0.055;",
      "}",
      "vec3 linearToSrgbVec(vec3 color) {",
      "  return vec3(linToSrgbCh(color.r), linToSrgbCh(color.g), linToSrgbCh(color.b));",
      "}",
    ],
    "\n",
  );

/** @hime5 effect-three.renderer.material-chunks.wgsl-pbr-helpers */
export const WGSL_PBR_HELPERS = EffArray.join(
  [
    "const PI_VAL: f32 = 3.14159265359;",
    "fn dGgx(nDotH: f32, rough: f32) -> f32 {",
    "  let alpha = rough * rough;",
    "  let a2 = alpha * alpha;",
    "  let denom = nDotH * nDotH * (a2 - 1.0) + 1.0;",
    "  return a2 / max(PI_VAL * denom * denom, 1e-6);",
    "}",
    "fn vSmithGgx(nDotV: f32, nDotL: f32, rough: f32) -> f32 {",
    "  let alpha = rough * rough;",
    "  let a2 = alpha * alpha;",
    "  let gv = nDotL * sqrt(nDotV * nDotV * (1.0 - a2) + a2);",
    "  let gl = nDotV * sqrt(nDotL * nDotL * (1.0 - a2) + a2);",
    "  return 0.5 / max(gv + gl, 1e-6);",
    "}",
    "fn fSchlick(cosTheta: f32, f0: vec3<f32>) -> vec3<f32> {",
    "  let factor = pow(1.0 - clamp(cosTheta, 0.0, 1.0), 5.0);",
    "  return f0 + (vec3<f32>(1.0) - f0) * factor;",
    "}",
    "fn evalLightDir(posType: vec4<f32>, worldPos: vec3<f32>) -> vec4<f32> {",
    "  if (posType.w < 1.5) {",
    "    return vec4<f32>(normalize(posType.xyz), 0.0);",
    "  }",
    "  let delta = posType.xyz - worldPos;",
    "  let dist = max(length(delta), 1e-4);",
    "  return vec4<f32>(delta / dist, dist);",
    "}",
    "fn evalLightAtten(posType: vec4<f32>, colorInt: vec4<f32>, dirDecay: vec4<f32>, spotParams: vec4<f32>, lightDir: vec3<f32>, dist: f32) -> f32 {",
    "  if (posType.w < 1.5) { return 1.0; }",
    "  var atten = 1.0;",
    "  if (dirDecay.w > 0.0) { atten = 1.0 / max(pow(dist, dirDecay.w), 0.01); }",
    "  if (colorInt.w > 0.0) {",
    "    let ratio = dist / colorInt.w;",
    "    let win = max(0.0, 1.0 - ratio * ratio * ratio * ratio);",
    "    atten = atten * win * win;",
    "  }",
    "  if (posType.w > 2.5) {",
    "    let cosAng = dot(lightDir, normalize(dirDecay.xyz));",
    "    let span = max(1e-6, spotParams.y - spotParams.x);",
    "    let lin = clamp((cosAng - spotParams.x) / span, 0.0, 1.0);",
    "    atten = atten * lin * lin * (3.0 - 2.0 * lin);",
    "  }",
    "  return atten;",
    "}",
  ],
  "\n",
);

/** @hime5 effect-three.renderer.material-chunks.glsl-pbr-helpers */
export const GLSL_PBR_HELPERS = EffArray.join(
  [
    "const float PI_VAL = 3.14159265359;",
    "float dGgx(float nDotH, float rough) {",
    "  float alpha = rough * rough;",
    "  float a2 = alpha * alpha;",
    "  float denom = nDotH * nDotH * (a2 - 1.0) + 1.0;",
    "  return a2 / max(PI_VAL * denom * denom, 1e-6);",
    "}",
    "float vSmithGgx(float nDotV, float nDotL, float rough) {",
    "  float alpha = rough * rough;",
    "  float a2 = alpha * alpha;",
    "  float gv = nDotL * sqrt(nDotV * nDotV * (1.0 - a2) + a2);",
    "  float gl = nDotV * sqrt(nDotL * nDotL * (1.0 - a2) + a2);",
    "  return 0.5 / max(gv + gl, 1e-6);",
    "}",
    "vec3 fSchlick(float cosTheta, vec3 f0) {",
    "  float factor = pow(1.0 - clamp(cosTheta, 0.0, 1.0), 5.0);",
    "  return f0 + (vec3(1.0) - f0) * factor;",
    "}",
    "vec4 evalLightDir(vec4 posType, vec3 worldPos) {",
    "  if (posType.w < 1.5) {",
    "    return vec4(normalize(posType.xyz), 0.0);",
    "  }",
    "  vec3 delta = posType.xyz - worldPos;",
    "  float dist = max(length(delta), 1e-4);",
    "  return vec4(delta / dist, dist);",
    "}",
    "float evalLightAtten(vec4 posType, vec4 colorInt, vec4 dirDecay, vec4 spotParams, vec3 lightDir, float dist) {",
    "  if (posType.w < 1.5) { return 1.0; }",
    "  float atten = 1.0;",
    "  if (dirDecay.w > 0.0) { atten = 1.0 / max(pow(dist, dirDecay.w), 0.01); }",
    "  if (colorInt.w > 0.0) {",
    "    float ratio = dist / colorInt.w;",
    "    float win = max(0.0, 1.0 - ratio * ratio * ratio * ratio);",
    "    atten = atten * win * win;",
    "  }",
    "  if (posType.w > 2.5) {",
    "    float cosAng = dot(lightDir, normalize(dirDecay.xyz));",
    "    float span = max(1e-6, spotParams.y - spotParams.x);",
    "    float lin = clamp((cosAng - spotParams.x) / span, 0.0, 1.0);",
    "    atten = atten * lin * lin * (3.0 - 2.0 * lin);",
    "  }",
    "  return atten;",
    "}",
  ],
  "\n",
);

const uniformWordCount = (entry: UserUniformBinding): number => {
  const count = Math.max(ONE, Math.trunc(entry.length ?? ONE));
  if (entry.type === "mat4") {
    return count * SIXTEEN;
  }
  if (entry.type === "mat3") {
    return count * TWELVE;
  }
  return count * FOUR;
};

const readNumericElem = (val: unknown): number => {
  if (Predicate.isNumber(val)) {
    return val;
  }
  if (Predicate.isBoolean(val)) {
    return Number(val);
  }
  return ZERO;
};

const appendOptAxis = (
  val: Readonly<Record<string, unknown>>,
  primary: string,
  alt: string,
): readonly number[] => {
  if (primary in val) {
    return [readNumericElem(val[primary])];
  }
  if (alt in val) {
    return [readNumericElem(val[alt])];
  }
  return [];
};

const extractVecObjectNums = (val: Readonly<Record<string, unknown>>): readonly number[] => {
  if ("red" in val && "green" in val && "blue" in val) {
    return [
      readNumericElem(val["red"]),
      readNumericElem(val["green"]),
      readNumericElem(val["blue"]),
    ];
  }
  if ("x" in val && "y" in val) {
    return [
      readNumericElem(val["x"]),
      readNumericElem(val["y"]),
      ...appendOptAxis(val, "zz", "z"),
      ...appendOptAxis(val, "ww", "w"),
    ];
  }
  return [];
};

const mapNumericList = (items: readonly unknown[]): readonly number[] => {
  const out: number[] = [];
  for (const item of items) {
    out.push(readNumericElem(item));
  }
  return out;
};

const flattenPrimitiveOrTyped = (val: unknown): readonly number[] => {
  if (Predicate.isNumber(val) || Predicate.isBoolean(val)) {
    return [readNumericElem(val)];
  }
  if (EffArray.isArray(val)) {
    return mapNumericList(val);
  }
  if (val instanceof Float32Array || val instanceof Int32Array || val instanceof Uint32Array) {
    return [...val];
  }
  return [];
};

const flattenUniformNums = (val: unknown): readonly number[] => {
  const direct = flattenPrimitiveOrTyped(val);
  if (direct.length > ZERO) {
    return direct;
  }
  if (Predicate.isObject(val)) {
    if ("elements" in val) {
      return flattenPrimitiveOrTyped(val["elements"]);
    }
    return extractVecObjectNums(val);
  }
  return [];
};

/** @hime5 effect-three.renderer.material-chunks.pack-views */
interface PackTargetViews {
  readonly f32: Float32Array;
  readonly i32: Int32Array;
  readonly u32: Uint32Array;
}

const writeVec4UniformSlot = (
  views: PackTargetViews,
  spec: Readonly<{ type: string; offset: number; nums: readonly number[] }>,
): number => {
  const isSigned = spec.type === "int" || spec.type === "ivec2";
  const isUnsigned =
    spec.type === "uint" || spec.type === "bool" || spec.type === "uvec2" || spec.type === "uvec3";
  for (let idx = ZERO; idx < FOUR; idx += ONE) {
    const val = spec.nums[idx] ?? ZERO;
    if (isSigned) {
      views.i32[spec.offset + idx] = Math.trunc(val);
    } else if (isUnsigned) {
      views.u32[spec.offset + idx] = Math.max(ZERO, Math.trunc(val));
    } else {
      views.f32[spec.offset + idx] = val;
    }
  }
  return FOUR;
};

const writeMat3UniformSlot = (
  f32: Float32Array,
  offset: number,
  nums: readonly number[],
): number => {
  for (let col = ZERO; col < THREE; col += ONE) {
    const src = col * THREE;
    const dst = offset + col * FOUR;
    f32[dst] = nums[src] ?? ZERO;
    f32[dst + ONE] = nums[src + ONE] ?? ZERO;
    f32[dst + TWO] = nums[src + TWO] ?? ZERO;
  }
  return TWELVE;
};

const writeSingleUniformItem = (
  views: PackTargetViews,
  spec: Readonly<{ type: string; offset: number; value: unknown }>,
): number => {
  const nums = flattenUniformNums(spec.value);
  if (spec.type === "mat4") {
    for (let idx = ZERO; idx < SIXTEEN; idx += ONE) {
      views.f32[spec.offset + idx] = nums[idx] ?? ZERO;
    }
    return SIXTEEN;
  }
  if (spec.type === "mat3") {
    return writeMat3UniformSlot(views.f32, spec.offset, nums);
  }
  return writeVec4UniformSlot(views, { type: spec.type, offset: spec.offset, nums });
};

const readUniformList = (raw: unknown): readonly unknown[] => {
  if (EffArray.isArray(raw)) {
    return raw;
  }
  return [];
};

const writeUniformEntry = (
  views: PackTargetViews,
  entry: UserUniformBinding,
  offset: number,
): number => {
  const raw = entry.readValue();
  if (Predicate.isUndefined(entry.length)) {
    return writeSingleUniformItem(views, { type: entry.type, offset, value: raw });
  }
  const list = readUniformList(raw);
  let cursor = offset;
  const count = Math.max(ONE, Math.trunc(entry.length));
  for (let idx = ZERO; idx < count; idx += ONE) {
    cursor += writeSingleUniformItem(views, { type: entry.type, offset: cursor, value: list[idx] });
  }
  return cursor - offset;
};

export const packUserUniformsBuffer = (uniforms: readonly UserUniformBinding[]): ArrayBuffer => {
  let totalWords = ZERO;
  for (const entry of uniforms) {
    totalWords += uniformWordCount(entry);
  }
  const buf = new ArrayBuffer(Math.max(FOUR, totalWords) * FOUR);
  const views: PackTargetViews = {
    f32: new Float32Array(buf),
    i32: new Int32Array(buf),
    u32: new Uint32Array(buf),
  };
  let cursor = ZERO;
  for (const entry of uniforms) {
    cursor += writeUniformEntry(views, entry, cursor);
  }
  return buf;
};
