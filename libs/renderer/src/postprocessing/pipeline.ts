import {
  FLIPPED,
  LAST_OFFSET,
  MIDPOINT,
  NOTHING,
  SMOOTH_SLOPE,
  STEP,
  TWICE,
  VEC4_SIZE,
  WHOLE,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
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
  width: Math.max(WHOLE, Math.trunc(width)),
  height: Math.max(WHOLE, Math.trunc(height)),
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
  let count = 0;
  for (const pass of pipeline.passes) {
    if (pass.enabled) {
      count += STEP;
    }
  }
  return count;
};

const luminance = (rgb: PixelRgb): number =>
  LUMA_R * rgb[X_OFFSET] + LUMA_G * rgb[Y_OFFSET] + LUMA_B * rgb[Z_OFFSET];

const bloomMask = (rgb: PixelRgb, threshold: number): number => {
  const lin = EffNumber.clamp((luminance(rgb) - threshold) / BLOOM_SMOOTH, {
    minimum: 0,
    maximum: 1,
  });
  return lin * lin * (SMOOTH_SLOPE - TWICE * lin);
};

const vignetteMixFactor = (meta: PixelMeta, offset: number): number => {
  const dx = (meta.uCoord - MIDPOINT) * offset;
  const dy = (meta.vCoord - MIDPOINT) * offset;
  return EffNumber.clamp(dx * dx + dy * dy, { minimum: 0, maximum: 1 });
};

const filmGrain = (idx: number, timeSeed: number): number => {
  const raw = Math.sin((idx + timeSeed) * GRAIN_A + GRAIN_B) * GRAIN_HASH_SCALE;
  return EffNumber.clamp(FILM_NOISE_BASE + (raw - Math.floor(raw)), {
    minimum: 0,
    maximum: 1,
  });
};

const sampleClampedRgb = (
  input: Float32Array,
  meta: Readonly<{ width: number; height: number }>,
  coords: GridCoords,
): PixelRgb => {
  const clampedCol = EffNumber.clamp(Math.round(coords.col), {
    minimum: 0,
    maximum: meta.width - LAST_OFFSET,
  });
  const clampedRow = EffNumber.clamp(Math.round(coords.row), {
    minimum: 0,
    maximum: meta.height - LAST_OFFSET,
  });
  const off = (clampedRow * meta.width + clampedCol) * VEC4_SIZE;
  return [
    input[off] ?? NOTHING,
    input[off + Y_OFFSET] ?? NOTHING,
    input[off + Z_OFFSET] ?? NOTHING,
  ];
};

const sampleCrossNeighbors = (
  ctx: SampleContext,
): readonly [PixelRgb, PixelRgb, PixelRgb, PixelRgb] => [
  sampleClampedRgb(ctx.input, ctx.meta, { col: ctx.meta.col + FLIPPED, row: ctx.meta.row }),
  sampleClampedRgb(ctx.input, ctx.meta, { col: ctx.meta.col + STEP, row: ctx.meta.row }),
  sampleClampedRgb(ctx.input, ctx.meta, { col: ctx.meta.col, row: ctx.meta.row + FLIPPED }),
  sampleClampedRgb(ctx.input, ctx.meta, { col: ctx.meta.col, row: ctx.meta.row + STEP }),
];

const averageRgb = (samples: readonly PixelRgb[]): PixelRgb => {
  let red = 0;
  let green = 0;
  let blue = 0;
  for (const item of samples) {
    red += item[X_OFFSET];
    green += item[Y_OFFSET];
    blue += item[Z_OFFSET];
  }
  const count = Math.max(WHOLE, samples.length);
  return [red / count, green / count, blue / count];
};

const lerpRgb = (first: PixelRgb, second: PixelRgb, weight: number): PixelRgb => {
  const mixAmt = EffNumber.clamp(weight, { minimum: 0, maximum: 1 });
  return [
    first[X_OFFSET] + (second[X_OFFSET] - first[X_OFFSET]) * mixAmt,
    first[Y_OFFSET] + (second[Y_OFFSET] - first[Y_OFFSET]) * mixAmt,
    first[Z_OFFSET] + (second[Z_OFFSET] - first[Z_OFFSET]) * mixAmt,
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
  if (threshold > NOTHING) {
    return threshold;
  }
  return DEFAULT_EDGE_THRESHOLD;
};

const applyScenePass: PassHandler = (ctx) => ctx.rgb;

const applyBloomPass: PassHandler = (ctx, pass) => {
  const boost = bloomMask(ctx.rgb, pass.threshold) * pass.strength;
  return [
    ctx.rgb[X_OFFSET] * (STEP + boost),
    ctx.rgb[Y_OFFSET] * (STEP + boost),
    ctx.rgb[Z_OFFSET] * (STEP + boost),
  ];
};

const applyVignettePass: PassHandler = (ctx, pass) => {
  const factor = vignetteMixFactor(ctx.meta, pass.radius);
  const target = WHOLE - EffNumber.clamp(pass.strength, { minimum: 0, maximum: 1 });
  return [
    ctx.rgb[X_OFFSET] + (target - ctx.rgb[X_OFFSET]) * factor,
    ctx.rgb[Y_OFFSET] + (target - ctx.rgb[Y_OFFSET]) * factor,
    ctx.rgb[Z_OFFSET] + (target - ctx.rgb[Z_OFFSET]) * factor,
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
  const gradX = luminance(neighbors[Y_OFFSET]) - luminance(neighbors[X_OFFSET]);
  const gradY = luminance(neighbors[W_OFFSET]) - luminance(neighbors[Z_OFFSET]);
  const edge = Math.hypot(gradX, gradY) * pass.strength;
  return [ctx.rgb[X_OFFSET] + edge, ctx.rgb[Y_OFFSET] + edge, ctx.rgb[Z_OFFSET] + edge];
};

const applyAoPass: PassHandler = (ctx, pass) => {
  const avg = averageRgb(sampleCrossNeighbors(ctx));
  const cavity = Math.max(NOTHING, luminance(avg) - luminance(ctx.rgb));
  const atten = WHOLE - EffNumber.clamp(cavity * pass.strength, { minimum: 0, maximum: 1 });
  return [ctx.rgb[X_OFFSET] * atten, ctx.rgb[Y_OFFSET] * atten, ctx.rgb[Z_OFFSET] * atten];
};

const applyTemporalPass: PassHandler = (ctx, pass) => {
  const feedback = paramOf(pass, "feedback", DEFAULT_TEMPORAL_FEEDBACK * pass.strength);
  return lerpRgb(ctx.rgb, averageRgb(sampleCrossNeighbors(ctx)), feedback);
};

const applySsrPass: PassHandler = (ctx, pass) => {
  const reflected = sampleClampedRgb(ctx.input, ctx.meta, {
    col: ctx.meta.col,
    row: ctx.meta.height - LAST_OFFSET - ctx.meta.row,
  });
  return lerpRgb(ctx.rgb, reflected, pass.strength * (WHOLE - ctx.meta.vCoord) * MIDPOINT);
};

const applyDofPass: PassHandler = (ctx, pass) => {
  const focus = paramOf(pass, "focus", MIDPOINT);
  const dist = Math.hypot(ctx.meta.uCoord - MIDPOINT, ctx.meta.vCoord - MIDPOINT);
  const weight = Math.abs(dist - focus) * pass.strength * pass.radius;
  return lerpRgb(ctx.rgb, averageRgb(sampleCrossNeighbors(ctx)), weight);
};

const applyMotionBlurPass: PassHandler = (ctx, pass) => {
  const velX = paramOf(pass, "velX", WHOLE);
  const velY = paramOf(pass, "velY", NOTHING);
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
  const noise = filmGrain(ctx.meta.idx, paramOf(pass, "time", NOTHING));
  const factor = WHOLE + noise * EffNumber.clamp(pass.strength, { minimum: 0, maximum: 1 });
  return [ctx.rgb[X_OFFSET] * factor, ctx.rgb[Y_OFFSET] * factor, ctx.rgb[Z_OFFSET] * factor];
};

const applyColorGradePass: PassHandler = (ctx, pass) => {
  const addVal = paramOf(pass, "add", NOTHING);
  const powVal = Math.max(Number.EPSILON, paramOf(pass, "pow", WHOLE));
  const mulVal = paramOf(pass, "mul", pass.strength);
  return [
    mulVal * Math.max(NOTHING, ctx.rgb[X_OFFSET] + addVal) ** powVal,
    mulVal * Math.max(NOTHING, ctx.rgb[Y_OFFSET] + addVal) ** powVal,
    mulVal * Math.max(NOTHING, ctx.rgb[Z_OFFSET] + addVal) ** powVal,
  ];
};

const applyLut3dPass: PassHandler = (ctx, pass) => {
  const gamma = Math.max(Number.EPSILON, paramOf(pass, "gamma", pass.strength));
  return [
    Math.max(NOTHING, ctx.rgb[X_OFFSET]) ** gamma,
    Math.max(NOTHING, ctx.rgb[Y_OFFSET]) ** gamma,
    Math.max(NOTHING, ctx.rgb[Z_OFFSET]) ** gamma,
  ];
};

const applyShaderPass: PassHandler = (ctx, pass) => {
  const gain = paramOf(pass, "gain", pass.strength);
  const bias = paramOf(pass, "bias", NOTHING);
  return [
    Math.max(NOTHING, ctx.rgb[X_OFFSET] * gain + bias),
    Math.max(NOTHING, ctx.rgb[Y_OFFSET] * gain + bias),
    Math.max(NOTHING, ctx.rgb[Z_OFFSET] * gain + bias),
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
  const off = idx * VEC4_SIZE;
  const uCoord = ((idx % dims.width) + MIDPOINT) / dims.width;
  const vCoord = (Math.floor(idx / dims.width) + MIDPOINT) / dims.height;
  buffers.normal.set([uCoord * TWICE - STEP, vCoord * TWICE - STEP, WHOLE, WHOLE], off);
  const lum = luminance([
    buffers.color[off] ?? NOTHING,
    buffers.color[off + Y_OFFSET] ?? NOTHING,
    buffers.color[off + Z_OFFSET] ?? NOTHING,
  ]);
  buffers.depth[idx] = EffNumber.clamp(lum, { minimum: 0, maximum: 1 });
  buffers.velocity.set([uCoord - MIDPOINT, vCoord - MIDPOINT], idx * TWICE);
};

export const evaluateMrtScenePass = (
  width: number,
  height: number,
  inputRgba: Float32Array,
): MrtSceneBuffers => {
  const safeW = Math.max(WHOLE, Math.trunc(width));
  const safeH = Math.max(WHOLE, Math.trunc(height));
  const pixelCount = Math.floor(inputRgba.length / VEC4_SIZE);
  const buffers: MrtSceneBuffers = {
    color: cloneFloat32(inputRgba),
    normal: new Float32Array(inputRgba.length),
    depth: new Float32Array(pixelCount),
    velocity: new Float32Array(pixelCount * TWICE),
  };
  for (let idx = 0; idx < pixelCount; idx += STEP) {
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
  const off = idx * VEC4_SIZE;
  const meta: PixelMeta = {
    idx,
    col,
    row,
    width: state.width,
    height: state.height,
    uCoord: (col + MIDPOINT) / state.width,
    vCoord: (row + MIDPOINT) / state.height,
  };
  const rgb: PixelRgb = [
    state.source[off] ?? NOTHING,
    state.source[off + Y_OFFSET] ?? NOTHING,
    state.source[off + Z_OFFSET] ?? NOTHING,
  ];
  const out = PASS_HANDLERS[pass.kind]({ rgb, input: state.source, meta }, pass);
  state.output.set(
    [out[X_OFFSET], out[Y_OFFSET], out[Z_OFFSET], state.source[off + W_OFFSET] ?? WHOLE],
    off,
  );
};

const runSinglePass = (
  pipeline: PostPipelineDescriptor,
  source: Float32Array,
  pass: PostPassDescriptor,
): Float32Array => {
  const output = new Float32Array(source.length);
  const state = {
    width: Math.max(WHOLE, pipeline.width),
    height: Math.max(WHOLE, pipeline.height),
    source,
    output,
  };
  const pixelCount = Math.floor(source.length / VEC4_SIZE);
  for (let idx = 0; idx < pixelCount; idx += STEP) {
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
