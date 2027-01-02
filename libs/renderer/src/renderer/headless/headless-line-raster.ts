import {
  MIDPOINT,
  NOTHING,
  STEP,
  VEC4_SIZE,
  WHOLE,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Number as EffNumber, Option } from "effect";

import type { Vec3 } from "#/renderer/contract.ts";
import type { MaterialDescriptor } from "#/types.ts";

export const normalizeClipDepth = (ndcZ: number, isWebGlDepth: boolean): number => {
  if (isWebGlDepth) {
    return ndcZ * MIDPOINT + MIDPOINT;
  }
  return ndcZ;
};

/** @hime5 effect-three.renderer.headless-line.point */
export interface HeadlessLinePoint {
  readonly sx: number;
  readonly sy: number;
  readonly invW: number;
  readonly world: Vec3;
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
  if (
    coord.x < NOTHING ||
    coord.x >= target.width ||
    coord.y < NOTHING ||
    coord.y >= target.height
  ) {
    return;
  }
  const off = (coord.y * target.width + coord.x) * VEC4_SIZE;
  target.linearBuf.set(
    [material.color.red, material.color.green, material.color.blue, material.opacity],
    off,
  );
};

/** @hime5 effect-three.renderer.headless-line.brush */
interface LineBrush {
  readonly isKept: (point: Vec3) => boolean;
  readonly material: MaterialDescriptor;
  readonly target: HeadlessLineTarget;
}

const pointAlong = (
  [first, second]: readonly [HeadlessLinePoint, HeadlessLinePoint],
  frac: number,
): Vec3 => {
  const near = first.invW * (WHOLE - frac);
  const far = second.invW * frac;
  const share = far / (near + far);
  return {
    x: first.world.x + (second.world.x - first.world.x) * share,
    y: first.world.y + (second.world.y - first.world.y) * share,
    zz: first.world.zz + (second.world.zz - first.world.zz) * share,
  };
};

const rasterizeLineSegment = (
  ends: readonly [HeadlessLinePoint, HeadlessLinePoint],
  { isKept, material, target }: LineBrush,
): void => {
  const [first, second] = ends;
  const dx = second.sx - first.sx;
  const dy = second.sy - first.sy;
  const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), WHOLE));
  for (let step = 0; step <= steps; step += STEP) {
    const frac = step / steps;
    const px = Math.round(first.sx + dx * frac);
    const py = Math.round(first.sy + dy * frac);
    if (isKept(pointAlong(ends, frac))) {
      writeLinePixel({ x: px, y: py }, material, target);
    }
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
): Float32Array => {
  const srcA = rgba[W_OFFSET];
  const invA = WHOLE - srcA;
  buf[off] = rgba[X_OFFSET] * srcA + (buf[off] ?? NOTHING) * invA;
  buf[off + Y_OFFSET] = rgba[Y_OFFSET] * srcA + (buf[off + Y_OFFSET] ?? NOTHING) * invA;
  buf[off + Z_OFFSET] = rgba[Z_OFFSET] * srcA + (buf[off + Z_OFFSET] ?? NOTHING) * invA;
  buf[off + W_OFFSET] = Math.min(WHOLE, srcA + (buf[off + W_OFFSET] ?? NOTHING));
  return buf;
};

export const writePixel = (
  target: HeadlessLineTarget,
  pixelIdx: number,
  sample: Readonly<{ rgba: readonly [number, number, number, number]; blending: string }>,
): void => {
  const off = pixelIdx * VEC4_SIZE;
  const { rgba, blending } = sample;
  if (blending === "normal" && rgba[W_OFFSET] < WHOLE) {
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
  EffNumber.between(depth, { minimum: 0, maximum: 1 }) &&
  (!depthTest || depth < (currentDepth ?? WHOLE));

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
  "line-list": { step: 2, reach: 1 },
  "line-strip": { step: 1, reach: 1 },
  "point-list": { step: 1, reach: 0 },
} as const;

export const rasterizeLineRange = (
  range: Readonly<{ start: number; end: number; topology: keyof typeof LINE_WALKS }>,
  spec: Readonly<{
    projectAt: (indexPos: number) => Option.Option<HeadlessLinePoint>;
  }> &
    LineBrush,
): number => {
  const { step, reach } = LINE_WALKS[range.topology];
  let lines = 0;
  for (let idx = range.start; idx + reach < range.end; idx += step) {
    const p0 = spec.projectAt(idx);
    const p1 = spec.projectAt(idx + reach);
    if (Option.isSome(p0) && Option.isSome(p1)) {
      rasterizeLineSegment([p0.value, p1.value], spec);
      lines += STEP;
    }
  }
  return lines;
};
