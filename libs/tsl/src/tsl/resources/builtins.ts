import { MIDPOINT, NOTHING, TWICE, VEC4_SIZE, WHOLE } from "@effect-three/numbers";
import { Predicate } from "effect";

import { exprOf } from "#/tsl/ast.ts";
import type { TslBuiltinName } from "#/tsl/ast.ts";
import type { TslInput } from "#/tsl/coerce.ts";
import { ensureFluent, tslFloat, tslUInt, tslVec2, tslVec3 } from "#/tsl/constructors.ts";
import type { TslTypeTag } from "#/tsl/contract.ts";
import type { TslExpr, TslTextureHandle } from "#/tsl/fluent/index.ts";
import { tslExpr } from "#/tsl/fluent/index.ts";
import { tslClamp, tslDot, tslExp2, tslFract, tslMax, tslMin } from "#/tsl/math-fluent.ts";

import { registerLightBuiltin, resolveLightKey, tslTexture } from "./resources.ts";

/** @hime5 effect-three.tsl.builtins.luma-red */
const LUMA_RED = 0.2126;

/** @hime5 effect-three.tsl.builtins.luma-green */
const LUMA_GREEN = 0.7152;

/** @hime5 effect-three.tsl.builtins.luma-blue */
const LUMA_BLUE = 0.0722;

/** @hime5 effect-three.tsl.builtins.ign-scale */
const IGN_SCALE = 52.9829189;

/** @hime5 effect-three.tsl.builtins.ign-x */
const IGN_X = 0.06711056;

/** @hime5 effect-three.tsl.builtins.ign-y */
const IGN_Y = 0.00583715;

/** @hime5 effect-three.tsl.builtins.pcg-mul-a */
const PCG_MUL_A = 747_796_405;

/** @hime5 effect-three.tsl.builtins.pcg-inc */
const PCG_INC = 2_891_336_453;

/** @hime5 effect-three.tsl.builtins.pcg-shift-a */
const PCG_SHIFT_A = 28;

/** @hime5 effect-three.tsl.builtins.pcg-mul-b */
const PCG_MUL_B = 277_803_737;

/** @hime5 effect-three.tsl.builtins.pcg-shift-b */
const PCG_SHIFT_B = 22;

/** @hime5 effect-three.tsl.builtins.pcg-u32-range */
const PCG_U32_RANGE = 4_294_967_296;

/** @hime5 effect-three.tsl.builtins.pcg-inv-u32 */
const PCG_INV_U32 = WHOLE / PCG_U32_RANGE;

/** @hime5 effect-three.tsl.builtins.dfg-c0 */
const DFG_C0 = -1;

/** @hime5 effect-three.tsl.builtins.dfg-c1 */
const DFG_C1 = -0.0275;

/** @hime5 effect-three.tsl.builtins.dfg-c2 */
const DFG_C2 = -0.572;

/** @hime5 effect-three.tsl.builtins.dfg-c3 */
const DFG_C3 = 0.022;

/** @hime5 effect-three.tsl.builtins.dfg-b0 */
const DFG_B0 = 1;

/** @hime5 effect-three.tsl.builtins.dfg-b1 */
const DFG_B1 = 0.0425;

/** @hime5 effect-three.tsl.builtins.dfg-b2 */
const DFG_B2 = 1.04;

/** @hime5 effect-three.tsl.builtins.dfg-b3 */
const DFG_B3 = -0.04;

/** @hime5 effect-three.tsl.builtins.dfg-exp */
const DFG_EXP = -9.28;

/** @hime5 effect-three.tsl.builtins.dfg-min-term */
const DFG_MIN_TERM = -1.04;

/** @hime5 effect-three.tsl.builtins.dfg-min-rough */
const DFG_MIN_ROUGH = 0.045;

const stageBuiltin = <TTag extends TslTypeTag>(
  type: TTag,
  name: TslBuiltinName,
  key?: string,
): TslExpr<TTag> => {
  if (Predicate.isNotUndefined(key) && key !== "") {
    return tslExpr(exprOf(type, { op: "builtin", type, name, key }));
  }
  return tslExpr(exprOf(type, { op: "builtin", type, name }));
};

export const tslPositionGeometry = (): TslExpr<"vec3"> => stageBuiltin("vec3", "positionGeometry");

export const tslPositionLocal = (): TslExpr<"vec3"> => stageBuiltin("vec3", "positionLocal");

export const tslPositionWorld = (): TslExpr<"vec3"> => stageBuiltin("vec3", "positionWorld");

export const tslPositionView = (): TslExpr<"vec3"> => stageBuiltin("vec3", "positionView");

export const tslPositionViewDirection = (): TslExpr<"vec3"> =>
  stageBuiltin("vec3", "positionViewDirection");

export const tslNormalGeometry = (): TslExpr<"vec3"> => stageBuiltin("vec3", "normalGeometry");

export const tslNormalLocal = (): TslExpr<"vec3"> => stageBuiltin("vec3", "normalLocal");

export const tslNormalWorld = (): TslExpr<"vec3"> => stageBuiltin("vec3", "normalWorld");

export const tslNormalWorldGeometry = (): TslExpr<"vec3"> =>
  stageBuiltin("vec3", "normalWorldGeometry");

export const tslNormalView = (): TslExpr<"vec3"> => stageBuiltin("vec3", "normalView");

export const tslNormalViewGeometry = (): TslExpr<"vec3"> =>
  stageBuiltin("vec3", "normalViewGeometry");

export const tslFrontFacing = (): TslExpr<"bool"> => stageBuiltin("bool", "frontFacing");

export const tslFaceDirection = (): TslExpr<"float"> =>
  tslFloat(tslFloat(tslFrontFacing()).mul(TWICE).sub(WHOLE));

export const tslNegateOnBackSide = (direction: TslInput): TslExpr<"vec3"> =>
  tslVec3(ensureFluent(direction, "vec3").mul(stageBuiltin("float", "sideDirection")));

export const tslFacetDirection = (): TslExpr<"float"> => stageBuiltin("float", "facetDirection");

export const tslVertexIndex = (): TslExpr<"uint"> => stageBuiltin("uint", "vertexIndex");

export const tslInstanceIndex = (): TslExpr<"uint"> => stageBuiltin("uint", "instanceIndex");

export const tslScreenUV = (): TslExpr<"vec2"> => stageBuiltin("vec2", "screenUV");

export const tslScreenCoordinate = (): TslExpr<"vec4"> => stageBuiltin("vec4", "screenCoordinate");

export const tslScreenSize = (): TslExpr<"vec2"> => stageBuiltin("vec2", "screenSize");

export const tslGlobalId = (): TslExpr<"uvec3"> => stageBuiltin("uvec3", "globalId");

export const tslCameraPosition = (): TslExpr<"vec3"> => stageBuiltin("vec3", "cameraPosition");

export const tslCameraNear = (): TslExpr<"float"> => stageBuiltin("float", "cameraNear");

export const tslCameraFar = (): TslExpr<"float"> => stageBuiltin("float", "cameraFar");

export const tslCameraViewMatrix = (): TslExpr<"mat4"> => stageBuiltin("mat4", "cameraViewMatrix");

export const tslCameraProjectionMatrix = (): TslExpr<"mat4"> =>
  stageBuiltin("mat4", "cameraProjectionMatrix");

export const tslCameraWorldMatrix = (): TslExpr<"mat4"> =>
  stageBuiltin("mat4", "cameraWorldMatrix");

export const tslModelViewProjection = (): TslExpr<"vec4"> =>
  stageBuiltin("vec4", "modelViewProjection");

export const tslModelWorldMatrix = (): TslExpr<"mat4"> => stageBuiltin("mat4", "modelWorldMatrix");

export const tslModelNormalMatrix = (): TslExpr<"mat3"> =>
  stageBuiltin("mat3", "modelNormalMatrix");

export const tslTangentView = (): TslExpr<"vec3"> => stageBuiltin("vec3", "tangentView");

export const tslBitangentView = (): TslExpr<"vec3"> => stageBuiltin("vec3", "bitangentView");

export const tslTangentViewFrame = (): TslExpr<"vec3"> => stageBuiltin("vec3", "tangentViewFrame");

export const tslBitangentViewFrame = (): TslExpr<"vec3"> =>
  stageBuiltin("vec3", "bitangentViewFrame");

export const tslOutput = (): TslExpr<"vec4"> => stageBuiltin("vec4", "output");

export const tslViewportTexture = (uv?: TslInput): TslTextureHandle => {
  let coord: TslInput = tslScreenUV();
  if (Predicate.isNotUndefined(uv)) {
    coord = uv;
  }
  return tslTexture("tsl_viewport_texture", coord);
};

export const tslViewportDepthTexture = (uv?: TslInput): TslExpr<"float"> => {
  let coord: TslInput = tslScreenUV();
  if (Predicate.isNotUndefined(uv)) {
    coord = uv;
  }
  const sampled = tslTexture("tsl_viewport_depth_texture", coord);
  return tslFloat(sampled.x);
};

export const tslViewportLinearDepth = (): TslExpr<"float"> =>
  stageBuiltin("float", "viewportLinearDepth");

export const tslToneMappingExposure = (): TslExpr<"float"> =>
  stageBuiltin("float", "toneMappingExposure");

export const tslDiffuseColor = (): TslExpr<"vec4"> => stageBuiltin("vec4", "diffuseColor");

export const tslAmbientOcclusion = (): TslExpr<"float"> =>
  stageBuiltin("float", "ambientOcclusion");

export const tslIrradiance = (): TslExpr<"vec3"> => stageBuiltin("vec3", "irradiance");

export const tslLightDirection = (): TslExpr<"vec3"> => stageBuiltin("vec3", "lightDirection");

export const tslLightColor = (): TslExpr<"vec3"> => stageBuiltin("vec3", "lightColor");

export const tslUnshadowedLightColor = (): TslExpr<"vec3"> =>
  stageBuiltin("vec3", "unshadowedLightColor");

export const tslLightShadow = (): TslExpr<"float"> => stageBuiltin("float", "lightShadow");

export const tslOutgoingLight = (): TslExpr<"vec3"> => stageBuiltin("vec3", "outgoingLight");

export const tslLightPosition = (light?: unknown): TslExpr<"vec3"> => {
  const key = resolveLightKey(light);
  const expr = stageBuiltin("vec3", "lightPosition", key);
  registerLightBuiltin(expr.ast, "lightPosition", { key, light });
  return expr;
};

export const tslLightTargetPosition = (light: unknown): TslExpr<"vec3"> => {
  const key = resolveLightKey(light);
  const expr = stageBuiltin("vec3", "lightTargetPosition", key);
  registerLightBuiltin(expr.ast, "lightTargetPosition", { key, light });
  return expr;
};

export const tslLightShadowMatrix = (light: unknown): TslExpr<"mat4"> => {
  const key = resolveLightKey(light);
  const expr = stageBuiltin("mat4", "lightShadowMatrix", key);
  registerLightBuiltin(expr.ast, "lightShadowMatrix", { key, light });
  return expr;
};

export const tslPi = (): TslExpr<"float"> => tslFloat(Math.PI);

export const tslLuminance = (rgb: TslInput, coeffs?: TslInput): TslExpr<"float"> => {
  let weights: TslInput = tslVec3(LUMA_RED, LUMA_GREEN, LUMA_BLUE);
  if (Predicate.isNotUndefined(coeffs)) {
    weights = coeffs;
  }
  return tslDot(rgb, weights);
};

export const tslPackNormalToRGB = (norm: TslInput): TslExpr<"vec3"> =>
  tslVec3(ensureFluent(norm, "vec3").mul(MIDPOINT).add(MIDPOINT));

export const tslUnpackRGBToNormal = (rgb: TslInput): TslExpr<"vec3"> =>
  tslVec3(ensureFluent(rgb, "vec3").mul(TWICE).sub(WHOLE));

export const tslInterleavedGradientNoise = (coord: TslInput): TslExpr<"float"> => {
  const projected = tslDot(coord, tslVec2(IGN_X, IGN_Y));
  return tslFloat(tslFract(tslFract(projected).mul(IGN_SCALE)));
};

export const tslHash = (seed: TslInput): TslExpr<"float"> => {
  const state = tslUInt(seed).mul(PCG_MUL_A).add(PCG_INC);
  const shift = state.shiftRight(PCG_SHIFT_A).add(VEC4_SIZE);
  const word = state.shiftRight(shift).bitXor(state).mul(PCG_MUL_B);
  const res = word.shiftRight(PCG_SHIFT_B).bitXor(word);
  return tslFloat(tslFloat(res).mul(PCG_INV_U32));
};

export const tslDfgLut = (
  spec: Readonly<{ roughness: TslInput; dotNV: TslInput }>,
): TslExpr<"vec2"> => {
  const rough = tslClamp(tslFloat(spec.roughness), DFG_MIN_ROUGH, WHOLE);
  const dotNv = tslClamp(tslFloat(spec.dotNV), NOTHING, WHOLE);
  const r0 = rough.mul(DFG_C0).add(DFG_B0);
  const r1 = rough.mul(DFG_C1).add(DFG_B1);
  const r2 = rough.mul(DFG_C2).add(DFG_B2);
  const r3 = rough.mul(DFG_C3).add(DFG_B3);
  const a004 = tslMin(r0.mul(r0), tslExp2(dotNv.mul(DFG_EXP)))
    .mul(r0)
    .add(r1);
  const scale = tslMax(NOTHING, a004.mul(DFG_MIN_TERM).add(r2));
  const bias = tslMax(NOTHING, a004.mul(-DFG_MIN_TERM).add(r3));
  return tslVec2(scale, bias);
};
