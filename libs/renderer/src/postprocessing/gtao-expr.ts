import { ONE, TWO, ZERO } from "@effect-three/core/numbers";
import {
  tslCos,
  tslDot,
  tslExpr,
  tslFloat,
  tslFn,
  tslInt,
  tslInterleavedGradientNoise,
  tslLoop,
  tslScreenCoordinate,
  tslSin,
  tslUniform,
  tslUv,
  tslVec2,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import type { tslTexture } from "@effect-three/tsl/tsl";
import { Effect, Option, Predicate } from "effect";

type TslVec2Expr = ReturnType<typeof tslVec2>;
type TslVec3Expr = ReturnType<typeof tslVec3>;
type TslVec4Expr = ReturnType<typeof tslVec4>;
type TslFloatExpr = ReturnType<typeof tslFloat>;
type TslTexHandle = ReturnType<typeof tslTexture>;
type TslFloatUniform = ReturnType<typeof tslUniform<number>>;
type TslAstVal = TslVec4Expr["ast"];

/** @hime5 effect-three.post.gtao-expr.consts */
const GTAO_NUM = {
  tau: Math.PI * TWO,
  maxSamples: 32,
  radiusStep: 0.002,
  minThick: 0.001,
  depthGain: 8,
  normBias: 0.15,
  bendWeight: 0.2,
  minFalloff: 0.0001,
  normEps: 0.0001,
  defaultRadius: 3.2,
  defaultThickness: 2,
  defaultDistExp: 1.4,
  defaultScale: 1.25,
  defaultSamples: 8,
  defaultTemporal: 0.1,
} as const;

/** @hime5 effect-three.post.gtao-expr.sample-node */
interface SampleCallbackNode {
  readonly kind: "sample";
  readonly sample: (uv: TslVec2Expr) => unknown;
}

/** @hime5 effect-three.post.gtao-expr.scalar-ref */
export interface MutableScalarRef {
  value: number;
}

/** @hime5 effect-three.post.gtao-expr.ref-key */
export type GtaoRefKey = "radius" | "thickness" | "distanceExponent" | "scale" | "samples";

/** @hime5 effect-three.post.gtao-expr.uniforms */
export interface GtaoUniformPack {
  readonly uRadius: TslFloatUniform;
  readonly uThickness: TslFloatUniform;
  readonly uDistExp: TslFloatUniform;
  readonly uScale: TslFloatUniform;
  readonly uSamples: TslFloatUniform;
  readonly uJitter: TslFloatUniform;
}

/** @hime5 effect-three.post.gtao-expr.vec-tag */
type GtaoVecTag = "vec4" | "vec3" | "float";

type TypedExpr<TTag extends GtaoVecTag> = Readonly<{
  type: TTag;
  ast: TslAstVal;
}>;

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

const isTypedExpr = <TTag extends GtaoVecTag>(val: unknown, tag: TTag): val is TypedExpr<TTag> =>
  Predicate.isObject(val) &&
  "type" in val &&
  val["type"] === tag &&
  "ast" in val &&
  Predicate.isObject(val["ast"]) &&
  "op" in val["ast"];

export const resolveVec4TslExpr = (input: unknown): TslVec4Expr => {
  if (isTypedExpr(input, "vec4")) {
    return tslExpr(input);
  }
  if (isTypedExpr(input, "vec3")) {
    return tslVec4(input, ONE);
  }
  if (isTypedExpr(input, "float")) {
    return tslVec4(input, input, input, ONE);
  }
  return tslVec4(ONE, ONE, ONE, ONE);
};

const isSampleCallbackNode = (val: unknown): val is SampleCallbackNode =>
  Predicate.isObject(val) &&
  "kind" in val &&
  val["kind"] === "sample" &&
  "sample" in val &&
  Predicate.isFunction(val["sample"]);

const sampleDepthExpr = (
  depthInput: unknown,
  depthTexOpt: Option.Option<TslTexHandle>,
  uvExpr: TslVec2Expr,
): TslFloatExpr => {
  if (isSampleCallbackNode(depthInput)) {
    return tslFloat(resolveVec4TslExpr(depthInput.sample(uvExpr)).x);
  }
  if (Option.isSome(depthTexOpt)) {
    return tslFloat(depthTexOpt.value.sample(uvExpr).x);
  }
  return tslFloat(resolveVec4TslExpr(depthInput).x);
};

const sampleNormalExpr = (
  normalInput: unknown,
  normalTexOpt: Option.Option<TslTexHandle>,
  uvExpr: TslVec2Expr,
): TslVec3Expr => {
  const epsVec = tslVec3(ZERO, ZERO, GTAO_NUM.normEps);
  if (isSampleCallbackNode(normalInput)) {
    const raw = resolveVec4TslExpr(normalInput.sample(uvExpr)).xyz;
    return tslVec3(raw.add(epsVec).normalize());
  }
  let packed: TslVec3Expr = tslVec3(resolveVec4TslExpr(normalInput).xyz);
  if (Option.isSome(normalTexOpt)) {
    packed = tslVec3(normalTexOpt.value.sample(uvExpr).xyz);
  }
  const unpacked = packed.mul(TWO).sub(ONE);
  return tslVec3(unpacked.add(epsVec).normalize());
};

/** @hime5 effect-three.post.gtao-expr.tap-ctx */
interface GtaoTapCtx {
  readonly depthInput: unknown;
  readonly depthTexOpt: Option.Option<TslTexHandle>;
  readonly normalInput: unknown;
  readonly normalTexOpt: Option.Option<TslTexHandle>;
  readonly uv: TslVec2Expr;
  readonly centerDepth: TslFloatExpr;
  readonly normalVec: TslVec3Expr;
  readonly stepRadius: TslFloatExpr;
  readonly safeThick: TslFloatExpr;
  readonly uDistExp: TslFloatUniform;
}

const evalGtaoHorizon = (
  ctx: GtaoTapCtx,
  sample: Readonly<{
    dirX: TslFloatExpr;
    dirY: TslFloatExpr;
    tapDepth: TslFloatExpr;
    tapNorm: TslVec3Expr;
  }>,
): TslFloatExpr => {
  const delta = ctx.centerDepth.sub(sample.tapDepth);
  const falloff = tslFloat(ONE)
    .sub(delta.abs().div(ctx.safeThick))
    .clamp(GTAO_NUM.minFalloff, ONE)
    .pow(ctx.uDistExp);
  const normalProj = ctx.normalVec.x
    .mul(sample.dirX)
    .add(ctx.normalVec.y.mul(sample.dirY))
    .mul(GTAO_NUM.normBias);
  const bend = tslFloat(ONE)
    .sub(tslDot(ctx.normalVec, sample.tapNorm).clamp(ZERO, ONE))
    .mul(GTAO_NUM.bendWeight);
  const horizon = delta.mul(GTAO_NUM.depthGain).add(normalProj).add(bend).clamp(ZERO, ONE);
  return tslFloat(horizon.mul(falloff));
};

const evalGtaoTap = (ctx: GtaoTapCtx, angle: TslFloatExpr): TslFloatExpr => {
  const dirX = tslFloat(tslCos(angle));
  const dirY = tslFloat(tslSin(angle));
  const tapUv = tslVec2(
    ctx.uv.x.add(dirX.mul(ctx.stepRadius)),
    ctx.uv.y.add(dirY.mul(ctx.stepRadius)),
  );
  const tapDepth = sampleDepthExpr(ctx.depthInput, ctx.depthTexOpt, tapUv);
  const tapNorm = sampleNormalExpr(ctx.normalInput, ctx.normalTexOpt, tapUv);
  return evalGtaoHorizon(ctx, { dirX, dirY, tapDepth, tapNorm });
};

export const makeGtaoRefs = (): Readonly<Record<GtaoRefKey, MutableScalarRef>> => ({
  radius: { value: GTAO_NUM.defaultRadius },
  thickness: { value: GTAO_NUM.defaultThickness },
  distanceExponent: { value: GTAO_NUM.defaultDistExp },
  scale: { value: GTAO_NUM.defaultScale },
  samples: { value: GTAO_NUM.defaultSamples },
});

export const snapGtaoParams = (
  refs: Readonly<Record<GtaoRefKey, Readonly<MutableScalarRef>>>,
  temporalOn: boolean,
): Readonly<{
  radius: number;
  thickness: number;
  distanceExponent: number;
  scale: number;
  samples: number;
  temporalBlend: number;
}> => {
  let temporalBlend = ZERO;
  if (temporalOn) {
    temporalBlend = GTAO_NUM.defaultTemporal;
  }
  return {
    radius: refs.radius.value,
    thickness: refs.thickness.value,
    distanceExponent: refs.distanceExponent.value,
    scale: refs.scale.value,
    samples: refs.samples.value,
    temporalBlend,
  };
};

export const makeGtaoUniforms = (
  refs: Readonly<Record<GtaoRefKey, Readonly<MutableScalarRef>>>,
): GtaoUniformPack => ({
  uRadius: tslUniform(refs.radius.value, "float", "uRadius"),
  uThickness: tslUniform(refs.thickness.value, "float", "uThickness"),
  uDistExp: tslUniform(refs.distanceExponent.value, "float", "uDistExp"),
  uScale: tslUniform(refs.scale.value, "float", "uScale"),
  uSamples: tslUniform(refs.samples.value, "float", "uSamples"),
  uJitter: tslUniform(ZERO, "float", "uJitter"),
});

export const syncGtaoUniforms = (
  uniforms: GtaoUniformPack,
  refs: Readonly<Record<GtaoRefKey, Readonly<MutableScalarRef>>>,
  temporalOn: boolean,
): void => {
  uniforms.uRadius.value = refs.radius.value;
  uniforms.uThickness.value = refs.thickness.value;
  uniforms.uDistExp.value = refs.distanceExponent.value;
  uniforms.uScale.value = refs.scale.value;
  uniforms.uSamples.value = refs.samples.value;
  uniforms.uJitter.value = ZERO;
  if (temporalOn) {
    uniforms.uJitter.value = ONE;
  }
};

export const buildGtaoTslExpr = (
  depthInput: unknown,
  normalInput: unknown,
  uniforms: GtaoUniformPack,
): TslVec4Expr => {
  const depthTexOpt = resolveSampleableTexture(depthInput);
  const normalTexOpt = resolveSampleableTexture(normalInput);
  const built = tslFn(() => {
    const uv = tslUv();
    const tapCtx: GtaoTapCtx = {
      depthInput,
      depthTexOpt,
      normalInput,
      normalTexOpt,
      uv,
      centerDepth: sampleDepthExpr(depthInput, depthTexOpt, uv),
      normalVec: sampleNormalExpr(normalInput, normalTexOpt, uv),
      stepRadius: tslFloat(uniforms.uRadius.mul(GTAO_NUM.radiusStep)),
      safeThick: tslFloat(uniforms.uThickness.max(GTAO_NUM.minThick)),
      uDistExp: uniforms.uDistExp,
    };
    const sampleCount = tslFloat(uniforms.uSamples.clamp(ONE, GTAO_NUM.maxSamples));
    const stepAngle = tslFloat(GTAO_NUM.tau).div(sampleCount);
    const noiseAngle = tslInterleavedGradientNoise(tslScreenCoordinate().xy)
      .mul(stepAngle)
      .mul(uniforms.uJitter);
    const occ = tslFloat(ZERO).toVar();
    tslLoop({ start: ZERO, end: tslInt(sampleCount) }, ({ index }) => {
      const tapAngle = tslFloat(tslFloat(index).mul(stepAngle).add(noiseAngle));
      occ.addAssign(evalGtaoTap(tapCtx, tapAngle));
    });
    const aoVal = tslFloat(ONE).sub(occ.div(sampleCount).mul(uniforms.uScale)).clamp(ZERO, ONE);
    return tslVec4(aoVal, aoVal, aoVal, ONE);
  })();
  return resolveVec4TslExpr(built);
};

/** @hime5 effect-three.post.gtao-expr.fxaa-consts */
const FXAA_NUM = {
  lumaR: 0.2126,
  lumaG: 0.7152,
  lumaB: 0.0722,
  contrastMin: 0.0312,
  contrastRel: 0.125,
  reduceMul: 0.03125,
  reduceMin: 0.0078125,
  spanMax: 8,
  tapA: -0.16666666666666666,
  tapB: 0.16666666666666666,
  half: 0.5,
} as const;

const fxaaLumaTsl = (rgb: TslVec3Expr): TslFloatExpr =>
  tslDot(rgb, tslVec3(FXAA_NUM.lumaR, FXAA_NUM.lumaG, FXAA_NUM.lumaB));

const sampleOffsetLuma = (
  tex: TslTexHandle,
  uv: TslVec2Expr,
  offset: TslVec2Expr,
): TslFloatExpr => {
  const sample = tex.sample(uv.add(offset));
  return fxaaLumaTsl(tslVec3(sample.xyz));
};

const computeFxaaDirection = (
  lumas: Readonly<{ nw: TslFloatExpr; ne: TslFloatExpr; sw: TslFloatExpr; se: TslFloatExpr }>,
  uTexelStep: ReturnType<typeof tslUniform<readonly [number, number]>>,
): TslVec2Expr => {
  const dir = tslVec2(
    lumas.nw.add(lumas.ne).sub(lumas.sw.add(lumas.se)).negate(),
    lumas.nw.add(lumas.sw).sub(lumas.ne.add(lumas.se)),
  );
  const sum = lumas.nw.add(lumas.ne).add(lumas.sw).add(lumas.se);
  const reduce = sum.mul(FXAA_NUM.reduceMul).max(FXAA_NUM.reduceMin);
  const invScale = tslFloat(ONE).div(dir.x.abs().min(dir.y.abs()).add(reduce));
  const scaled = dir.mul(invScale).clamp(-FXAA_NUM.spanMax, FXAA_NUM.spanMax);
  return tslVec2(scaled.mul(uTexelStep));
};

const sampleFxaaCornerLumas = (
  tex: TslTexHandle,
  uv: TslVec2Expr,
  uTexelStep: ReturnType<typeof tslUniform<readonly [number, number]>>,
): Readonly<{ nw: TslFloatExpr; ne: TslFloatExpr; sw: TslFloatExpr; se: TslFloatExpr }> => {
  const negX = uTexelStep.x.negate();
  const negY = uTexelStep.y.negate();
  return {
    nw: sampleOffsetLuma(tex, uv, tslVec2(negX, negY)),
    ne: sampleOffsetLuma(tex, uv, tslVec2(uTexelStep.x, negY)),
    sw: sampleOffsetLuma(tex, uv, tslVec2(negX, uTexelStep.y)),
    se: sampleOffsetLuma(tex, uv, tslVec2(uTexelStep.x, uTexelStep.y)),
  };
};

const computeFxaaLumaRange = (
  lumaM: TslFloatExpr,
  lumas: Readonly<{ nw: TslFloatExpr; ne: TslFloatExpr; sw: TslFloatExpr; se: TslFloatExpr }>,
): Readonly<{ range: TslFloatExpr; lumaMax: TslFloatExpr }> => {
  const minTop = lumas.nw.min(lumas.ne);
  const minBot = lumas.sw.min(lumas.se);
  const lumaMin = lumaM.min(minTop.min(minBot));
  const maxTop = lumas.nw.max(lumas.ne);
  const maxBot = lumas.sw.max(lumas.se);
  const lumaMax = tslFloat(lumaM.max(maxTop.max(maxBot)));
  return { range: tslFloat(lumaMax.sub(lumaMin)), lumaMax };
};

const resolveFxaaFilteredRgb = (
  tex: TslTexHandle,
  spec: Readonly<{
    uv: TslVec2Expr;
    colM: TslVec4Expr;
    clamped: TslVec2Expr;
    range: TslFloatExpr;
    lumaMax: TslFloatExpr;
  }>,
): TslVec3Expr => {
  const tapA = tex.sample(spec.uv.add(spec.clamped.mul(FXAA_NUM.tapA))).xyz;
  const tapB = tex.sample(spec.uv.add(spec.clamped.mul(FXAA_NUM.tapB))).xyz;
  const aaRgb = tslVec3(tapA.add(tapB).mul(FXAA_NUM.half));
  const threshold = spec.lumaMax.mul(FXAA_NUM.contrastRel).max(FXAA_NUM.contrastMin);
  const useAa = spec.range.greaterThanEqual(threshold);
  return tslVec3(useAa.select(aaRgb, tslVec3(spec.colM.xyz)));
};

export const buildFxaaTslExpr = (
  input: unknown,
  uTexelStep: ReturnType<typeof tslUniform<readonly [number, number]>>,
): TslVec4Expr => {
  const texOpt = resolveSampleableTexture(input);
  if (Option.isNone(texOpt)) {
    return resolveVec4TslExpr(input);
  }
  const uv = tslUv();
  const colM = texOpt.value.sample(uv);
  const lumas = sampleFxaaCornerLumas(texOpt.value, uv, uTexelStep);
  const stats = computeFxaaLumaRange(fxaaLumaTsl(tslVec3(colM.xyz)), lumas);
  const clamped = computeFxaaDirection(lumas, uTexelStep);
  const outRgb = resolveFxaaFilteredRgb(texOpt.value, { uv, colM, clamped, ...stats });
  return tslVec4(outRgb, colM.ww);
};

export const invokeCustomHook = <TFrame>(
  hookFn: ((frame: TFrame) => void | Effect.Effect<void>) | undefined,
  frame: TFrame,
): Effect.Effect<void> => {
  if (Predicate.isUndefined(hookFn)) {
    return Effect.void;
  }
  const res = hookFn(frame);
  if (Effect.isEffect(res)) {
    return res;
  }
  return Effect.void;
};
