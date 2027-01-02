import { MIDPOINT, NOTHING, STEP, TWICE, VEC3_SIZE, WHOLE } from "@effect-three/numbers";
import {
  tslFloat,
  tslFn,
  tslLuminance,
  tslMix,
  tslSafeHalfFloat,
  tslSmoothstep,
  tslUv,
  tslVec2,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";
import type { tslUniform } from "@effect-three/tsl/tsl";
import { Array as EffArray } from "effect";

import type { TslFloatUniform, TslTexHandle, TslVec2Expr, TslVec4Expr } from "./texture-input.ts";

type FloatExpr = ReturnType<typeof tslFloat>;

export type BloomTint = ReturnType<typeof tslUniform<readonly [number, number, number]>>;

/** @hime5 effect-three.post.bloom-expr.levels */
export const BLOOM_LEVELS = [
  { kernelRadius: 6, factor: 1 },
  { kernelRadius: 10, factor: 0.8 },
  { kernelRadius: 14, factor: 0.6 },
  { kernelRadius: 18, factor: 0.4 },
  { kernelRadius: 22, factor: 0.2 },
] as const;

/** @hime5 effect-three.post.bloom-expr.nums */
const BLOOM_NUM = { gaussianScale: 0.39894, mirror: 1.2 } as const;

/** @hime5 effect-three.post.bloom-expr.high-pass-input */
export interface BloomHighPassInput {
  readonly input: TslVec4Expr;
  readonly threshold: TslFloatUniform;
  readonly smoothWidth: TslFloatUniform;
}

export const buildHighPass = ({
  input,
  threshold,
  smoothWidth,
}: BloomHighPassInput): TslVec4Expr => {
  const color = tslSafeHalfFloat(input);
  const kept = tslSmoothstep(threshold, threshold.add(smoothWidth), tslLuminance(color.xyz));
  return tslVec4(tslMix(tslVec4(NOTHING), color, kept));
};

/** @hime5 effect-three.post.bloom-expr.tap */
interface BlurTap {
  readonly offset: number;
  readonly weight: number;
}

const gaussianAt = (index: number, kernelRadius: number): number => {
  const sigma = kernelRadius / VEC3_SIZE;
  const falloff = Math.exp((-MIDPOINT * index * index) / (sigma * sigma));
  return (BLOOM_NUM.gaussianScale * falloff) / sigma;
};

const weightAt = (index: number, kernelRadius: number): number => {
  if (index < kernelRadius) {
    return gaussianAt(index, kernelRadius);
  }
  return NOTHING;
};

const blurTaps = (kernelRadius: number): readonly BlurTap[] =>
  EffArray.makeBy(Math.floor(kernelRadius / TWICE), (pair: number): BlurTap => {
    const near = pair * TWICE + WHOLE;
    const nearWeight = weightAt(near, kernelRadius);
    const farWeight = weightAt(near + STEP, kernelRadius);
    const weight = nearWeight + farWeight;
    return { offset: (near * nearWeight + (near + STEP) * farWeight) / weight, weight };
  });

export const buildBlur = (
  source: TslTexHandle,
  texelStep: TslVec2Expr,
  kernelRadius: number,
): TslVec4Expr => {
  const uv = tslUv();
  const blurred = tslFn(() => {
    const center = source.sample(uv).xyz.mul(gaussianAt(NOTHING, kernelRadius));
    const sum = tslVec3(center).toVar();
    for (const { offset, weight } of blurTaps(kernelRadius)) {
      const shift = tslVec2(texelStep.mul(offset)).toConst();
      const ahead = source.sample(uv.add(shift)).xyz;
      const behind = source.sample(uv.sub(shift)).xyz;
      sum.addAssign(ahead.add(behind).mul(weight));
    }
    return tslVec4(sum, WHOLE);
  });
  return tslVec4(blurred());
};

const levelWeight = (factor: number, radius: TslFloatUniform): FloatExpr =>
  tslFloat(tslMix(factor, BLOOM_NUM.mirror - factor, radius));

export const buildComposite = (
  blurs: readonly TslTexHandle[],
  tints: readonly BloomTint[],
  uniforms: Readonly<{ strength: TslFloatUniform; radius: TslFloatUniform }>,
): TslVec4Expr => {
  let sum = tslVec4(NOTHING);
  for (const [[blur, tint], { factor }] of EffArray.zip(EffArray.zip(blurs, tints), BLOOM_LEVELS)) {
    const weight = levelWeight(factor, uniforms.radius);
    const scaled = tslVec4(tint, WHOLE).mul(weight);
    const glow = blur.sample(tslUv());
    sum = tslVec4(sum.add(scaled.mul(glow)));
  }
  return tslVec4(sum.mul(uniforms.strength));
};
