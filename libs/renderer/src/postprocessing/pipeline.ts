import { FOUR, HALF, NEG_ONE, ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { Number as EffNumber } from "effect";

import type { PassKind, PostPassDescriptor } from "#/types.ts";

/** @hime5 effect-three.postprocessing.pipeline.luma-r */
const LUMA_R = 0.2126;

/** @hime5 effect-three.postprocessing.pipeline.luma-g */
const LUMA_G = 0.7152;

/** @hime5 effect-three.postprocessing.pipeline.luma-b */
const LUMA_B = 0.0722;

/** @hime5 effect-three.postprocessing.pipeline.grain-scale */
const GRAIN_HASH_SCALE = 43_758.5453;

/** @hime5 effect-three.postprocessing.pipeline.grain-a */
const GRAIN_A = 12.9898;

/** @hime5 effect-three.postprocessing.pipeline.grain-b */
const GRAIN_B = 78.233;

/** @hime5 effect-three.postprocessing.pipeline.film-base */
const FILM_NOISE_BASE = 0.1;

/** @hime5 effect-three.postprocessing.pipeline.bloom-smooth */
const BLOOM_SMOOTH = 0.05;

/** @hime5 effect-three.postprocessing.pipeline.default-edge-thresh */
const DEFAULT_EDGE_THRESHOLD = 0.05;

/** @hime5 effect-three.postprocessing.pipeline.default-feedback */
const DEFAULT_TEMPORAL_FEEDBACK = 0.1;

/** @hime5 effect-three.postprocessing.pipeline.descriptor */
export interface PostPipelineDescriptor {
  readonly width: number;
  readonly height: number;
  readonly passes: readonly PostPassDescriptor[];
}

/** @hime5 effect-three.postprocessing.pipeline.mrt-buffers */
export interface MrtSceneBuffers {
  readonly color: Float32Array;
  readonly normal: Float32Array;
  readonly depth: Float32Array;
  readonly velocity: Float32Array;
}

/** @hime5 effect-three.postprocessing.pipeline.pixel-rgb */
type PixelRgb = readonly [number, number, number];

/** @hime5 effect-three.postprocessing.pipeline.pixel-meta */
interface PixelMeta {
  readonly idx: number;
  readonly col: number;
  readonly row: number;
  readonly width: number;
  readonly height: number;
  readonly uCoord: number;
  readonly vCoord: number;
}

/** @hime5 effect-three.postprocessing.pipeline.grid-coords */
interface GridCoords {
  readonly col: number;
  readonly row: number;
}

/** @hime5 effect-three.postprocessing.pipeline.sample-ctx */
interface SampleContext {
  readonly rgb: PixelRgb;
  readonly input: Float32Array;
  readonly meta: PixelMeta;
}

/** @hime5 effect-three.postprocessing.pipeline.pass-handler */
type PassHandler = (ctx: SampleContext, pass: PostPassDescriptor) => PixelRgb;

const cloneFloat32 = (source: Float32Array): Float32Array => {
  const copy = new Float32Array(source.length);
  copy.set(source);
  return copy;
};

const paramOf = (pass: PostPassDescriptor, key: string, fallback: number): number =>
  pass.parameters[key] ?? fallback;

export const createPipeline = (
  width: number,
  height: number,
  passes: readonly PostPassDescriptor[] = [],
): PostPipelineDescriptor => ({
  width: Math.max(ONE, Math.trunc(width)),
  height: Math.max(ONE, Math.trunc(height)),
  passes,
});

export const addPass = (
  pipeline: PostPipelineDescriptor,
  pass: PostPassDescriptor,
): PostPipelineDescriptor => ({
  ...pipeline,
  passes: [...pipeline.passes, pass],
});

export const togglePass = (
  pipeline: PostPipelineDescriptor,
  passId: string,
  enabled: boolean,
): PostPipelineDescriptor => {
  const next: PostPassDescriptor[] = [];
  for (const pass of pipeline.passes) {
    if (pass.id === passId) {
      next.push({ ...pass, enabled });
    } else {
      next.push(pass);
    }
  }
  return { ...pipeline, passes: next };
};

export const countEnabledPasses = (pipeline: PostPipelineDescriptor): number => {
  let count = ZERO;
  for (const pass of pipeline.passes) {
    if (pass.enabled) {
      count += ONE;
    }
  }
  return count;
};

const luminance = (rgb: PixelRgb): number =>
  LUMA_R * rgb[ZERO] + LUMA_G * rgb[ONE] + LUMA_B * rgb[TWO];

const bloomMask = (rgb: PixelRgb, threshold: number): number => {
  const lin = EffNumber.clamp((luminance(rgb) - threshold) / BLOOM_SMOOTH, {
    minimum: ZERO,
    maximum: ONE,
  });
  return lin * lin * (THREE - TWO * lin);
};

const vignetteMixFactor = (meta: PixelMeta, offset: number): number => {
  const dx = (meta.uCoord - HALF) * offset;
  const dy = (meta.vCoord - HALF) * offset;
  return EffNumber.clamp(dx * dx + dy * dy, { minimum: ZERO, maximum: ONE });
};

const filmGrain = (idx: number, timeSeed: number): number => {
  const raw = Math.sin((idx + timeSeed) * GRAIN_A + GRAIN_B) * GRAIN_HASH_SCALE;
  return EffNumber.clamp(FILM_NOISE_BASE + (raw - Math.floor(raw)), {
    minimum: ZERO,
    maximum: ONE,
  });
};

const sampleClampedRgb = (
  input: Float32Array,
  meta: Readonly<{ width: number; height: number }>,
  coords: GridCoords,
): PixelRgb => {
  const clampedCol = EffNumber.clamp(Math.round(coords.col), {
    minimum: ZERO,
    maximum: meta.width - ONE,
  });
  const clampedRow = EffNumber.clamp(Math.round(coords.row), {
    minimum: ZERO,
    maximum: meta.height - ONE,
  });
  const off = (clampedRow * meta.width + clampedCol) * FOUR;
  return [input[off] ?? ZERO, input[off + ONE] ?? ZERO, input[off + TWO] ?? ZERO];
};

const sampleCrossNeighbors = (
  ctx: SampleContext,
): readonly [PixelRgb, PixelRgb, PixelRgb, PixelRgb] => [
  sampleClampedRgb(ctx.input, ctx.meta, { col: ctx.meta.col + NEG_ONE, row: ctx.meta.row }),
  sampleClampedRgb(ctx.input, ctx.meta, { col: ctx.meta.col + ONE, row: ctx.meta.row }),
  sampleClampedRgb(ctx.input, ctx.meta, { col: ctx.meta.col, row: ctx.meta.row + NEG_ONE }),
  sampleClampedRgb(ctx.input, ctx.meta, { col: ctx.meta.col, row: ctx.meta.row + ONE }),
];

const averageRgb = (samples: readonly PixelRgb[]): PixelRgb => {
  let red = ZERO;
  let green = ZERO;
  let blue = ZERO;
  for (const item of samples) {
    red += item[ZERO];
    green += item[ONE];
    blue += item[TWO];
  }
  const count = Math.max(ONE, samples.length);
  return [red / count, green / count, blue / count];
};

const lerpRgb = (first: PixelRgb, second: PixelRgb, weight: number): PixelRgb => {
  const mixAmt = EffNumber.clamp(weight, { minimum: ZERO, maximum: ONE });
  return [
    first[ZERO] + (second[ZERO] - first[ZERO]) * mixAmt,
    first[ONE] + (second[ONE] - first[ONE]) * mixAmt,
    first[TWO] + (second[TWO] - first[TWO]) * mixAmt,
  ];
};

const neighborLumaSpan = (centerLuma: number, neighbors: readonly PixelRgb[]): number => {
  let minLuma = centerLuma;
  let maxLuma = centerLuma;
  for (const item of neighbors) {
    const val = luminance(item);
    minLuma = Math.min(minLuma, val);
    maxLuma = Math.max(maxLuma, val);
  }
  return maxLuma - minLuma;
};

const resolveEdgeThreshold = (threshold: number): number => {
  if (threshold > ZERO) {
    return threshold;
  }
  return DEFAULT_EDGE_THRESHOLD;
};

const applyScenePass: PassHandler = (ctx) => ctx.rgb;

const applyBloomPass: PassHandler = (ctx, pass) => {
  const boost = bloomMask(ctx.rgb, pass.threshold) * pass.strength;
  return [
    ctx.rgb[ZERO] * (ONE + boost),
    ctx.rgb[ONE] * (ONE + boost),
    ctx.rgb[TWO] * (ONE + boost),
  ];
};

const applyVignettePass: PassHandler = (ctx, pass) => {
  const factor = vignetteMixFactor(ctx.meta, pass.radius);
  const target = ONE - EffNumber.clamp(pass.strength, { minimum: ZERO, maximum: ONE });
  return [
    ctx.rgb[ZERO] + (target - ctx.rgb[ZERO]) * factor,
    ctx.rgb[ONE] + (target - ctx.rgb[ONE]) * factor,
    ctx.rgb[TWO] + (target - ctx.rgb[TWO]) * factor,
  ];
};

const applyAntiAliasPass: PassHandler = (ctx, pass) => {
  const neighbors = sampleCrossNeighbors(ctx);
  if (neighborLumaSpan(luminance(ctx.rgb), neighbors) <= resolveEdgeThreshold(pass.threshold)) {
    return ctx.rgb;
  }
  return lerpRgb(ctx.rgb, averageRgb(neighbors), pass.strength);
};

const applyOutlinePass: PassHandler = (ctx, pass) => {
  const neighbors = sampleCrossNeighbors(ctx);
  const gradX = luminance(neighbors[ONE]) - luminance(neighbors[ZERO]);
  const gradY = luminance(neighbors[THREE]) - luminance(neighbors[TWO]);
  const edge = Math.hypot(gradX, gradY) * pass.strength;
  return [ctx.rgb[ZERO] + edge, ctx.rgb[ONE] + edge, ctx.rgb[TWO] + edge];
};

const applyAoPass: PassHandler = (ctx, pass) => {
  const avg = averageRgb(sampleCrossNeighbors(ctx));
  const cavity = Math.max(ZERO, luminance(avg) - luminance(ctx.rgb));
  const atten = ONE - EffNumber.clamp(cavity * pass.strength, { minimum: ZERO, maximum: ONE });
  return [ctx.rgb[ZERO] * atten, ctx.rgb[ONE] * atten, ctx.rgb[TWO] * atten];
};

const applyTemporalPass: PassHandler = (ctx, pass) => {
  const feedback = paramOf(pass, "feedback", DEFAULT_TEMPORAL_FEEDBACK * pass.strength);
  return lerpRgb(ctx.rgb, averageRgb(sampleCrossNeighbors(ctx)), feedback);
};

const applySsrPass: PassHandler = (ctx, pass) => {
  const reflected = sampleClampedRgb(ctx.input, ctx.meta, {
    col: ctx.meta.col,
    row: ctx.meta.height - ONE - ctx.meta.row,
  });
  return lerpRgb(ctx.rgb, reflected, pass.strength * (ONE - ctx.meta.vCoord) * HALF);
};

const applyDofPass: PassHandler = (ctx, pass) => {
  const focus = paramOf(pass, "focus", HALF);
  const dist = Math.hypot(ctx.meta.uCoord - HALF, ctx.meta.vCoord - HALF);
  const weight = Math.abs(dist - focus) * pass.strength * pass.radius;
  return lerpRgb(ctx.rgb, averageRgb(sampleCrossNeighbors(ctx)), weight);
};

const applyMotionBlurPass: PassHandler = (ctx, pass) => {
  const velX = paramOf(pass, "velX", ONE);
  const velY = paramOf(pass, "velY", ZERO);
  const tapA = sampleClampedRgb(ctx.input, ctx.meta, {
    col: ctx.meta.col + velX,
    row: ctx.meta.row + velY,
  });
  const tapB = sampleClampedRgb(ctx.input, ctx.meta, {
    col: ctx.meta.col - velX,
    row: ctx.meta.row - velY,
  });
  return lerpRgb(ctx.rgb, averageRgb([tapA, tapB]), pass.strength * pass.radius);
};

const applyFilmPass: PassHandler = (ctx, pass) => {
  const noise = filmGrain(ctx.meta.idx, paramOf(pass, "time", ZERO));
  const factor = ONE + noise * EffNumber.clamp(pass.strength, { minimum: ZERO, maximum: ONE });
  return [ctx.rgb[ZERO] * factor, ctx.rgb[ONE] * factor, ctx.rgb[TWO] * factor];
};

const applyColorGradePass: PassHandler = (ctx, pass) => {
  const addVal = paramOf(pass, "add", ZERO);
  const powVal = Math.max(Number.EPSILON, paramOf(pass, "pow", ONE));
  const mulVal = paramOf(pass, "mul", pass.strength);
  return [
    mulVal * Math.max(ZERO, ctx.rgb[ZERO] + addVal) ** powVal,
    mulVal * Math.max(ZERO, ctx.rgb[ONE] + addVal) ** powVal,
    mulVal * Math.max(ZERO, ctx.rgb[TWO] + addVal) ** powVal,
  ];
};

const applyLut3dPass: PassHandler = (ctx, pass) => {
  const gamma = Math.max(Number.EPSILON, paramOf(pass, "gamma", pass.strength));
  return [
    Math.max(ZERO, ctx.rgb[ZERO]) ** gamma,
    Math.max(ZERO, ctx.rgb[ONE]) ** gamma,
    Math.max(ZERO, ctx.rgb[TWO]) ** gamma,
  ];
};

const applyShaderPass: PassHandler = (ctx, pass) => {
  const gain = paramOf(pass, "gain", pass.strength);
  const bias = paramOf(pass, "bias", ZERO);
  return [
    Math.max(ZERO, ctx.rgb[ZERO] * gain + bias),
    Math.max(ZERO, ctx.rgb[ONE] * gain + bias),
    Math.max(ZERO, ctx.rgb[TWO] * gain + bias),
  ];
};

/** @hime5 effect-three.postprocessing.pipeline.pass-dispatch */
const PASS_HANDLERS: Record<PassKind, PassHandler> = {
  scene: applyScenePass,
  bloom: applyBloomPass,
  vignette: applyVignettePass,
  fxaa: applyAntiAliasPass,
  smaa: applyAntiAliasPass,
  outline: applyOutlinePass,
  ssao: applyAoPass,
  gtao: applyAoPass,
  taa: applyTemporalPass,
  traa: applyTemporalPass,
  ssr: applySsrPass,
  dof: applyDofPass,
  "motion-blur": applyMotionBlurPass,
  film: applyFilmPass,
  "color-grading": applyColorGradePass,
  lut3d: applyLut3dPass,
  shader: applyShaderPass,
};

const writeMrtPixel = (
  buffers: MrtSceneBuffers,
  dims: Readonly<{ width: number; height: number }>,
  idx: number,
): void => {
  const off = idx * FOUR;
  const uCoord = ((idx % dims.width) + HALF) / dims.width;
  const vCoord = (Math.floor(idx / dims.width) + HALF) / dims.height;
  buffers.normal.set([uCoord * TWO - ONE, vCoord * TWO - ONE, ONE, ONE], off);
  const lum = luminance([
    buffers.color[off] ?? ZERO,
    buffers.color[off + ONE] ?? ZERO,
    buffers.color[off + TWO] ?? ZERO,
  ]);
  buffers.depth[idx] = EffNumber.clamp(lum, { minimum: ZERO, maximum: ONE });
  buffers.velocity.set([uCoord - HALF, vCoord - HALF], idx * TWO);
};

export const evaluateMrtScenePass = (
  width: number,
  height: number,
  inputRgba: Float32Array,
): MrtSceneBuffers => {
  const safeW = Math.max(ONE, Math.trunc(width));
  const safeH = Math.max(ONE, Math.trunc(height));
  const pixelCount = Math.floor(inputRgba.length / FOUR);
  const buffers: MrtSceneBuffers = {
    color: cloneFloat32(inputRgba),
    normal: new Float32Array(inputRgba.length),
    depth: new Float32Array(pixelCount),
    velocity: new Float32Array(pixelCount * TWO),
  };
  for (let idx = ZERO; idx < pixelCount; idx += ONE) {
    writeMrtPixel(buffers, { width: safeW, height: safeH }, idx);
  }
  return buffers;
};

const writePassPixel = (
  state: Readonly<{ width: number; height: number; source: Float32Array; output: Float32Array }>,
  pass: PostPassDescriptor,
  idx: number,
): void => {
  const col = idx % state.width;
  const row = Math.floor(idx / state.width);
  const off = idx * FOUR;
  const meta: PixelMeta = {
    idx,
    col,
    row,
    width: state.width,
    height: state.height,
    uCoord: (col + HALF) / state.width,
    vCoord: (row + HALF) / state.height,
  };
  const rgb: PixelRgb = [
    state.source[off] ?? ZERO,
    state.source[off + ONE] ?? ZERO,
    state.source[off + TWO] ?? ZERO,
  ];
  const out = PASS_HANDLERS[pass.kind]({ rgb, input: state.source, meta }, pass);
  state.output.set([out[ZERO], out[ONE], out[TWO], state.source[off + THREE] ?? ONE], off);
};

const runSinglePass = (
  pipeline: PostPipelineDescriptor,
  source: Float32Array,
  pass: PostPassDescriptor,
): Float32Array => {
  const output = new Float32Array(source.length);
  const state = {
    width: Math.max(ONE, pipeline.width),
    height: Math.max(ONE, pipeline.height),
    source,
    output,
  };
  const pixelCount = Math.floor(source.length / FOUR);
  for (let idx = ZERO; idx < pixelCount; idx += ONE) {
    writePassPixel(state, pass, idx);
  }
  return output;
};

export const evaluatePipelineBuffer = (
  pipeline: PostPipelineDescriptor,
  inputRgba: Float32Array,
): Float32Array => {
  let current = cloneFloat32(inputRgba);
  for (const pass of pipeline.passes) {
    if (pass.enabled) {
      current = runSinglePass(pipeline, current, pass);
    }
  }
  return current;
};
