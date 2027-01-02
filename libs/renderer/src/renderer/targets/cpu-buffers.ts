import { BYTE_MAX, NOTHING, STEP, WHOLE } from "@effect-three/numbers";

import type { ClearParts } from "#/renderer/contract.ts";

/** @hime5 effect-three.renderer.canvas-targets.rgba-stride */
const RGBA_CHANNELS = 4;

const copySubRectRows = <TBuf extends Float32Array | Uint8Array>(
  buf: TBuf,
  out: TBuf,
  spec: Readonly<{
    srcWidth: number;
    rect: Readonly<{ x: number; y: number; width: number; height: number }>;
  }>,
): TBuf => {
  for (let row = 0; row < spec.rect.height; row += STEP) {
    const srcStart = ((spec.rect.y + row) * spec.srcWidth + spec.rect.x) * RGBA_CHANNELS;
    out.set(
      buf.subarray(srcStart, srcStart + spec.rect.width * RGBA_CHANNELS),
      row * spec.rect.width * RGBA_CHANNELS,
    );
  }
  return out;
};

export const extractSubRectFloat32 = (
  buf: Float32Array,
  srcWidth: number,
  rect: Readonly<{ x: number; y: number; width: number; height: number }>,
): Float32Array =>
  copySubRectRows(buf, new Float32Array(rect.width * rect.height * RGBA_CHANNELS), {
    srcWidth,
    rect,
  });

export const extractSubRectUint8 = (
  buf: Uint8Array,
  srcWidth: number,
  rect: Readonly<{ x: number; y: number; width: number; height: number }>,
): Uint8Array =>
  copySubRectRows(buf, new Uint8Array(rect.width * rect.height * RGBA_CHANNELS), {
    srcWidth,
    rect,
  });

/** @hime5 effect-three.renderer.canvas-targets.cube-eps */
const CUBE_DIR_EPS = 1e-6;

/** @hime5 effect-three.renderer.canvas-targets.pair-stride */
const PAIR_STRIDE = 2;

const cubeFaceUv = (
  face: number,
  sc: number,
  tc: number,
): Readonly<{ face: number; uVal: number; vVal: number }> => ({
  face,
  uVal: sc / PAIR_STRIDE + WHOLE / PAIR_STRIDE,
  vVal: tc / PAIR_STRIDE + WHOLE / PAIR_STRIDE,
});

const pickAxisFace = (
  val: number,
  pos: Readonly<{ face: number; sc: number; tc: number }>,
  neg: Readonly<{ face: number; sc: number; tc: number }>,
): Readonly<{ face: number; uVal: number; vVal: number }> => {
  const ma = Math.max(CUBE_DIR_EPS, Math.abs(val));
  if (val >= NOTHING) {
    return cubeFaceUv(pos.face, pos.sc / ma, pos.tc / ma);
  }
  return cubeFaceUv(neg.face, neg.sc / ma, neg.tc / ma);
};

export const selectCubeFaceUv = (
  dx: number,
  dy: number,
  dz: number,
): Readonly<{ face: number; uVal: number; vVal: number }> => {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const az = Math.abs(dz);
  if (ax >= ay && ax >= az) {
    return pickAxisFace(dx, { face: 0, sc: -dz, tc: -dy }, { face: 1, sc: dz, tc: -dy });
  }
  if (ay >= ax && ay >= az) {
    return pickAxisFace(
      dy,
      { face: PAIR_STRIDE, sc: dx, tc: dz },
      { face: PAIR_STRIDE + WHOLE, sc: dx, tc: -dz },
    );
  }
  return pickAxisFace(
    dz,
    { face: RGBA_CHANNELS, sc: dx, tc: -dy },
    { face: RGBA_CHANNELS + WHOLE, sc: -dx, tc: -dy },
  );
};

/** @hime5 effect-three.renderer.canvas-targets.cpu-buffers */
export interface HeadlessCpuBuffers {
  readonly width: number;
  readonly height: number;
  readonly colorBuf: Uint8Array;
  readonly linearBuf: Float32Array;
  readonly depthBuf: Float32Array;
}

export const createCpuBuffers = (width: number, height: number): HeadlessCpuBuffers => {
  const safeW = Math.max(WHOLE, Math.trunc(width));
  const safeH = Math.max(WHOLE, Math.trunc(height));
  return {
    width: safeW,
    height: safeH,
    colorBuf: new Uint8Array(safeW * safeH * RGBA_CHANNELS),
    linearBuf: new Float32Array(safeW * safeH * RGBA_CHANNELS),
    depthBuf: new Float32Array(safeW * safeH),
  };
};

export const sliceCpuBuffers = (
  { width, height }: HeadlessCpuBuffers,
  layers: Float32Array,
  layer: number,
): HeadlessCpuBuffers => {
  const length = width * height * RGBA_CHANNELS;
  const start = layer * length;
  return { ...createCpuBuffers(width, height), linearBuf: layers.subarray(start, start + length) };
};

export const clearCpuBuffers = (
  buffers: HeadlessCpuBuffers,
  {
    rgba,
    depth,
    parts,
  }: Readonly<{
    rgba: readonly [number, number, number, number];
    depth: number;
    parts: ClearParts;
  }>,
): void => {
  const count = buffers.width * buffers.height;
  if (parts.depth) {
    buffers.depthBuf.fill(depth);
  }
  if (!parts.color) {
    return;
  }
  for (let idx = 0; idx < count; idx += STEP) {
    buffers.linearBuf.set(rgba, idx * RGBA_CHANNELS);
  }
};

export const flushCpuLinearToBytes = (buffers: HeadlessCpuBuffers): void => {
  const len = buffers.width * buffers.height * RGBA_CHANNELS;
  for (let idx = 0; idx < len; idx += STEP) {
    const val = buffers.linearBuf[idx] ?? NOTHING;
    let clamped = val;
    if (clamped < NOTHING) {
      clamped = NOTHING;
    } else if (clamped > WHOLE) {
      clamped = WHOLE;
    }
    buffers.colorBuf[idx] = Math.round(clamped * BYTE_MAX);
  }
};
