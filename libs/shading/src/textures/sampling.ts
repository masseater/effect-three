import { FOUR, HALF, ONE, TWO, ZERO } from "@effect-three/core/numbers";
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
const ZERO_SAMPLE: RgbaSample = { red: ZERO, green: ZERO, blue: ZERO, alpha: ONE };

const wrapRepeatOrMirror = (coord: number, mode: TextureWrapMode): number => {
  const frac = coord - Math.floor(coord);
  if (mode === "repeat") {
    if (frac >= ONE) {
      return ZERO;
    }
    return frac;
  }
  if (Math.abs(Math.floor(coord) % TWO) === ONE) {
    return ONE - frac;
  }
  return frac;
};

const wrapCoord = (coord: number, mode: TextureWrapMode): number => {
  if (mode === "clamp-to-edge") {
    return EffNumber.clamp(coord, { minimum: ZERO, maximum: ONE });
  }
  return wrapRepeatOrMirror(coord, mode);
};

const wrapTexelIndex = (idx: number, size: number, mode: TextureWrapMode): number => {
  const truncated = Math.trunc(idx);
  if (mode === "clamp-to-edge") {
    return EffNumber.clamp(truncated, { minimum: ZERO, maximum: size - ONE });
  }
  if (mode === "repeat") {
    return ((truncated % size) + size) % size;
  }
  const period = size * TWO;
  const wrapped = ((truncated % period) + period) % period;
  if (wrapped >= size) {
    return period - ONE - wrapped;
  }
  return wrapped;
};

export const texelFetch = (texture: TextureDescriptor, col: number, row: number): RgbaSample => {
  if (Option.isNone(texture.data)) {
    return ZERO_SAMPLE;
  }
  const clampedCol = EffNumber.clamp(Math.trunc(col), {
    minimum: ZERO,
    maximum: texture.width - ONE,
  });
  const clampedRow = EffNumber.clamp(Math.trunc(row), {
    minimum: ZERO,
    maximum: texture.height - ONE,
  });
  const offset = (clampedRow * texture.width + clampedCol) * FOUR;
  const arr = texture.data.value;
  return {
    red: arr[offset] ?? ZERO,
    green: arr[offset + ONE] ?? ZERO,
    blue: arr[offset + TWO] ?? ZERO,
    alpha: arr[offset + TWO + ONE] ?? ONE,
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
  const top = lerpSample(fetchWrapped(texture, x0, y0), fetchWrapped(texture, x0 + ONE, y0), fx);
  const bottom = lerpSample(
    fetchWrapped(texture, x0, y0 + ONE),
    fetchWrapped(texture, x0 + ONE, y0 + ONE),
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
  return sampleBilinear(texture, uWrapped * texture.width - HALF, vWrapped * texture.height - HALF);
};

const axisFace = (value: number, posFace: number): number => {
  if (value >= ZERO) {
    return posFace;
  }
  return posFace + ONE;
};

export const cubeFaceIndex = (dir: Vec3): number => {
  const ax = Math.abs(dir.x);
  const ay = Math.abs(dir.y);
  const az = Math.abs(dir.zz);
  if (ax >= ay && ax >= az) {
    return axisFace(dir.x, ZERO);
  }
  if (ay >= az) {
    return axisFace(dir.y, TWO);
  }
  return axisFace(dir.zz, FOUR);
};

export const mipLevelCount = (width: number, height: number): number =>
  Math.floor(Math.log2(Math.max(ONE, width, height))) + ONE;

const writeCheckerRow = (
  pixels: Float32Array,
  row: number,
  params: Readonly<{ dim: number; cellSize: number }>,
): void => {
  for (let col = ZERO; col < params.dim; col += ONE) {
    const parity = (Math.floor(row / params.cellSize) + Math.floor(col / params.cellSize)) % TWO;
    let shade = ONE;
    if (parity === ZERO) {
      shade = ZERO;
    }
    const off = (row * params.dim + col) * FOUR;
    pixels[off] = shade;
    pixels[off + ONE] = shade;
    pixels[off + TWO] = shade;
    pixels[off + TWO + ONE] = ONE;
  }
};

export const createCheckerTexture = (size: number, cells = TWO): TextureDescriptor => {
  const dim = Math.max(TWO, Math.trunc(size));
  const cellSize = Math.max(ONE, Math.floor(dim / Math.max(ONE, cells)));
  const pixels = new Float32Array(dim * dim * FOUR);
  for (let row = ZERO; row < dim; row += ONE) {
    writeCheckerRow(pixels, row, { dim, cellSize });
  }
  return dataTexture({ id: "checker", width: dim, height: dim, data: pixels });
};
