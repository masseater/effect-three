import { FOUR, HALF, ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { Number as EffNumber, Option } from "effect";

import type { MaterialDescriptor } from "#/types.ts";

export const normalizeClipDepth = (ndcZ: number, isWebGlDepth: boolean): number => {
  if (isWebGlDepth) {
    return ndcZ * HALF + HALF;
  }
  return ndcZ;
};

/** @hime5 effect-three.renderer.headless-line.point */
export interface HeadlessLinePoint {
  readonly sx: number;
  readonly sy: number;
}

/** @hime5 effect-three.renderer.headless-line.target */
export interface HeadlessLineTarget {
  readonly width: number;
  readonly height: number;
  readonly linearBuf: Float32Array;
}

const writeLinePixel = (
  coord: Readonly<{ x: number; y: number }>,
  material: MaterialDescriptor,
  target: HeadlessLineTarget,
): void => {
  if (coord.x < ZERO || coord.x >= target.width || coord.y < ZERO || coord.y >= target.height) {
    return;
  }
  const off = (coord.y * target.width + coord.x) * FOUR;
  target.linearBuf.set(
    [material.color.red, material.color.green, material.color.blue, material.opacity],
    off,
  );
};

const rasterizeLineSegment = (
  ends: readonly [HeadlessLinePoint, HeadlessLinePoint],
  material: MaterialDescriptor,
  target: HeadlessLineTarget,
): void => {
  const [first, second] = ends;
  const dx = second.sx - first.sx;
  const dy = second.sy - first.sy;
  const span = Math.max(Math.abs(dx), Math.abs(dy));
  const steps = Math.max(ONE, Math.ceil(span));
  for (let step = ZERO; step <= steps; step += ONE) {
    const frac = step / steps;
    const px = Math.round(first.sx + dx * frac);
    const py = Math.round(first.sy + dy * frac);
    writeLinePixel({ x: px, y: py }, material, target);
  }
};

export const edgeFn = (
  first: Readonly<{ sx: number; sy: number }>,
  second: Readonly<{ sx: number; sy: number }>,
  pt: Readonly<{ x: number; y: number }>,
): number =>
  (second.sx - first.sx) * (pt.y - first.sy) - (second.sy - first.sy) * (pt.x - first.sx);

const blendNormalPixel = (
  buf: Float32Array,
  off: number,
  rgba: readonly [number, number, number, number],
): void => {
  const srcA = rgba[THREE];
  const invA = ONE - srcA;
  buf[off] = rgba[ZERO] * srcA + (buf[off] ?? ZERO) * invA;
  buf[off + ONE] = rgba[ONE] * srcA + (buf[off + ONE] ?? ZERO) * invA;
  buf[off + TWO] = rgba[TWO] * srcA + (buf[off + TWO] ?? ZERO) * invA;
  buf[off + THREE] = Math.min(ONE, srcA + (buf[off + THREE] ?? ZERO));
};

export const writePixel = (
  target: HeadlessLineTarget,
  pixelIdx: number,
  sample: Readonly<{ rgba: readonly [number, number, number, number]; blending: string }>,
): void => {
  const off = pixelIdx * FOUR;
  const { rgba, blending } = sample;
  if (blending === "normal" && rgba[THREE] < ONE) {
    blendNormalPixel(target.linearBuf, off, rgba);
    return;
  }
  target.linearBuf.set(rgba, off);
};

export const passesDepthTest = (
  depth: number,
  currentDepth: number | undefined,
  depthTest: boolean,
): boolean =>
  EffNumber.between(depth, { minimum: ZERO, maximum: ONE }) &&
  (!depthTest || depth < (currentDepth ?? ONE));

export const writeShadedFragment = (
  target: HeadlessLineTarget & Readonly<{ depthBuf: Float32Array }>,
  pixelIdx: number,
  sample: Readonly<{
    rgba: readonly [number, number, number, number];
    depth: number;
    blending: string;
    depthWrite: boolean;
  }>,
): void => {
  writePixel(target, pixelIdx, { rgba: sample.rgba, blending: sample.blending });
  if (sample.depthWrite) {
    target.depthBuf[pixelIdx] = sample.depth;
  }
};

/** @hime5 effect-three.renderer.headless-line.walks */
const LINE_WALKS = {
  "line-list": { step: TWO, reach: ONE },
  "line-strip": { step: ONE, reach: ONE },
  "point-list": { step: ONE, reach: ZERO },
} as const;

export const rasterizeLineRange = (
  range: Readonly<{ start: number; end: number; topology: keyof typeof LINE_WALKS }>,
  spec: Readonly<{
    projectAt: (indexPos: number) => Option.Option<HeadlessLinePoint>;
    material: MaterialDescriptor;
    target: HeadlessLineTarget;
  }>,
): number => {
  const { step, reach } = LINE_WALKS[range.topology];
  let lines = ZERO;
  for (let idx = range.start; idx + reach < range.end; idx += step) {
    const p0 = spec.projectAt(idx);
    const p1 = spec.projectAt(idx + reach);
    if (Option.isSome(p0) && Option.isSome(p1)) {
      rasterizeLineSegment([p0.value, p1.value], spec.material, spec.target);
      lines += ONE;
    }
  }
  return lines;
};
