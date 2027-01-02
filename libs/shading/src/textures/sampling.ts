import {
  LAST_OFFSET,
  MIDPOINT,
  NOTHING,
  PAIR_SIZE,
  STEP,
  TWICE,
  VEC2_SIZE,
  VEC4_SIZE,
  WHOLE,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Number as EffNumber, Option } from "effect";

import type { TextureDescriptor, TextureWrapMode, Vec2, Vec3 } from "#/types.ts";

import { dataTexture } from "./descriptors.ts";

/** @hime5 effect-three.textures.sampling.rgba */
export interface RgbaSample {
  readonly red: number;
  readonly green: number;
  readonly blue: number;
  readonly alpha: number;
}

/** @hime5 effect-three.textures.sampling.zero-sample */
const ZERO_SAMPLE: RgbaSample = { red: 0, green: 0, blue: 0, alpha: 1 };

const wrapRepeatOrMirror = (coord: number, mode: TextureWrapMode): number => {
  const frac = coord - Math.floor(coord);
  if (mode === "repeat") {
    if (frac >= WHOLE) {
      return NOTHING;
    }
    return frac;
  }
  if (Math.abs(Math.floor(coord) % PAIR_SIZE) === WHOLE) {
    return WHOLE - frac;
  }
  return frac;
};

const wrapCoord = (coord: number, mode: TextureWrapMode): number => {
  if (mode === "clamp-to-edge") {
    return EffNumber.clamp(coord, { minimum: 0, maximum: 1 });
  }
  return wrapRepeatOrMirror(coord, mode);
};

const wrapTexelIndex = (idx: number, size: number, mode: TextureWrapMode): number => {
  const truncated = Math.trunc(idx);
  if (mode === "clamp-to-edge") {
    return EffNumber.clamp(truncated, { minimum: 0, maximum: size - LAST_OFFSET });
  }
  if (mode === "repeat") {
    return ((truncated % size) + size) % size;
  }
  const period = size * TWICE;
  const wrapped = ((truncated % period) + period) % period;
  if (wrapped >= size) {
    return period - STEP - wrapped;
  }
  return wrapped;
};

export const texelFetch = (texture: TextureDescriptor, col: number, row: number): RgbaSample => {
  if (Option.isNone(texture.data)) {
    return ZERO_SAMPLE;
  }
  const clampedCol = EffNumber.clamp(Math.trunc(col), {
    minimum: 0,
    maximum: texture.width - LAST_OFFSET,
  });
  const clampedRow = EffNumber.clamp(Math.trunc(row), {
    minimum: 0,
    maximum: texture.height - LAST_OFFSET,
  });
  const offset = (clampedRow * texture.width + clampedCol) * VEC4_SIZE;
  const arr = texture.data.value;
  return {
    red: arr[offset] ?? NOTHING,
    green: arr[offset + Y_OFFSET] ?? NOTHING,
    blue: arr[offset + Z_OFFSET] ?? NOTHING,
    alpha: arr[offset + Z_OFFSET + Y_OFFSET] ?? WHOLE,
  };
};

const fetchWrapped = (texture: TextureDescriptor, col: number, row: number): RgbaSample =>
  texelFetch(
    texture,
    wrapTexelIndex(col, texture.width, texture.wrapS),
    wrapTexelIndex(row, texture.height, texture.wrapT),
  );

const lerpSample = (first: RgbaSample, second: RgbaSample, alpha: number): RgbaSample => ({
  red: first.red + (second.red - first.red) * alpha,
  green: first.green + (second.green - first.green) * alpha,
  blue: first.blue + (second.blue - first.blue) * alpha,
  alpha: first.alpha + (second.alpha - first.alpha) * alpha,
});

const sampleBilinear = (texture: TextureDescriptor, px: number, py: number): RgbaSample => {
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const fx = px - x0;
  const fy = py - y0;
  const top = lerpSample(fetchWrapped(texture, x0, y0), fetchWrapped(texture, x0 + WHOLE, y0), fx);
  const bottom = lerpSample(
    fetchWrapped(texture, x0, y0 + WHOLE),
    fetchWrapped(texture, x0 + WHOLE, y0 + WHOLE),
    fx,
  );
  return lerpSample(top, bottom, fy);
};

export const sampleTexture2D = (texture: TextureDescriptor, uv: Vec2): RgbaSample => {
  const uWrapped = wrapCoord(uv.x, texture.wrapS);
  const vWrapped = wrapCoord(uv.y, texture.wrapT);
  if (texture.magFilter === "nearest") {
    return texelFetch(
      texture,
      Math.floor(uWrapped * texture.width),
      Math.floor(vWrapped * texture.height),
    );
  }
  return sampleBilinear(
    texture,
    uWrapped * texture.width - MIDPOINT,
    vWrapped * texture.height - MIDPOINT,
  );
};

const axisFace = (value: number, posFace: number): number => {
  if (value >= NOTHING) {
    return posFace;
  }
  return posFace + STEP;
};

export const cubeFaceIndex = (dir: Vec3): number => {
  const ax = Math.abs(dir.x);
  const ay = Math.abs(dir.y);
  const az = Math.abs(dir.zz);
  if (ax >= ay && ax >= az) {
    return axisFace(dir.x, NOTHING);
  }
  if (ay >= az) {
    return axisFace(dir.y, VEC2_SIZE);
  }
  return axisFace(dir.zz, VEC4_SIZE);
};

export const mipLevelCount = (width: number, height: number): number =>
  Math.floor(Math.log2(Math.max(WHOLE, width, height))) + WHOLE;

const writeCheckerRow = (
  pixels: Float32Array,
  row: number,
  params: Readonly<{ dim: number; cellSize: number }>,
): Float32Array => {
  for (let col = 0; col < params.dim; col += STEP) {
    const parity =
      (Math.floor(row / params.cellSize) + Math.floor(col / params.cellSize)) % PAIR_SIZE;
    let shade = 1;
    if (parity === NOTHING) {
      shade = NOTHING;
    }
    pixels.set([shade, shade, shade, WHOLE], (row * params.dim + col) * VEC4_SIZE);
  }
  return pixels;
};

export const createCheckerTexture = (size: number, cells = VEC2_SIZE): TextureDescriptor => {
  const dim = Math.max(VEC2_SIZE, Math.trunc(size));
  const cellSize = Math.max(WHOLE, Math.floor(dim / Math.max(WHOLE, cells)));
  const pixels = new Float32Array(dim * dim * VEC4_SIZE);
  for (let row = 0; row < dim; row += STEP) {
    writeCheckerRow(pixels, row, { dim, cellSize });
  }
  return dataTexture({ id: "checker", width: dim, height: dim, data: pixels });
};
