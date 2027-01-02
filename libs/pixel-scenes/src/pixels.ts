import {
  BYTE_MAX,
  LINEAR_TO_SRGB_THRESHOLD,
  NOTHING,
  SRGB_GAMMA,
  SRGB_OFFSET,
  SRGB_SCALE,
  SRGB_SLOPE,
  STEP,
  WHOLE,
} from "@effect-three/numbers";
import { Array as EffArray, Effect, Number as EffNumber, Predicate } from "effect";

/** @hime5 effect-three.pixel-match.pixels.sample-table */
const SAMPLE = { n3: 3, n4: 4 } as const;

/** @hime5 effect-three.pixel-match.unit-range */
const UNIT_RANGE = { minimum: 0, maximum: 1 } as const;

/** @hime5 effect-three.pixel-match.frame-size */
export const FRAME_SIZE = 96;

/** @hime5 effect-three.pixel-match.difference */
export interface PixelDifference {
  readonly largest: number;
  readonly litPixels: number;
}

export const encodeSrgbByte = (linear: number): number => {
  const value = EffNumber.clamp(linear, UNIT_RANGE);
  if (value <= LINEAR_TO_SRGB_THRESHOLD) {
    return Math.round(value * SRGB_SLOPE * BYTE_MAX);
  }
  return Math.round((SRGB_SCALE * value ** (WHOLE / SRGB_GAMMA) - SRGB_OFFSET) * BYTE_MAX);
};

const encodeShade = (shade: number, alpha: number): number => {
  if (alpha <= NOTHING) {
    return encodeSrgbByte(shade);
  }
  return Math.round(encodeSrgbByte(shade / alpha) * alpha);
};

export const encodeTexels = (linear: readonly number[]): readonly number[] =>
  EffArray.map((shade: number, index) => {
    const place = index % SAMPLE.n4;
    const alpha = EffNumber.clamp(linear[index - place + SAMPLE.n3] ?? WHOLE, UNIT_RANGE);
    if (place === SAMPLE.n3) {
      return Math.round(alpha * BYTE_MAX);
    }
    return encodeShade(shade, alpha);
  })(linear);

const readDrawn = Effect.fn(function* readDrawn(
  bitmap: ImageBitmap,
  alpha: boolean,
): Effect.fn.Return<Uint8ClampedArray> {
  const context = new OffscreenCanvas(FRAME_SIZE, FRAME_SIZE).getContext("2d", { alpha });
  if (Predicate.isNull(context)) {
    return yield* Effect.die("the 2d context is missing");
  }
  context.drawImage(bitmap, NOTHING, NOTHING);
  return context.getImageData(NOTHING, NOTHING, FRAME_SIZE, FRAME_SIZE).data;
});

export const readCanvas = Effect.fn(function* readCanvas(
  canvas: HTMLCanvasElement,
): Effect.fn.Return<readonly number[]> {
  const bitmap = yield* Effect.promise(() => createImageBitmap(canvas));
  const overBlack = yield* readDrawn(bitmap, false);
  const seeThrough = yield* readDrawn(bitmap, true);
  return Array.from(overBlack, (shade, index) => {
    if (index % SAMPLE.n4 === SAMPLE.n3) {
      return seeThrough[index] ?? NOTHING;
    }
    return shade;
  });
});

export const comparePixels = (
  first: ArrayLike<number>,
  second: ArrayLike<number>,
): PixelDifference => {
  let largest = 0;
  const lit = new Set<number>();
  for (const index of EffArray.range(NOTHING, FRAME_SIZE * FRAME_SIZE * SAMPLE.n4 - STEP)) {
    const one = first[index] ?? NOTHING;
    const other = second[index] ?? NOTHING;
    largest = Math.max(largest, Math.abs(one - other));
    if (index % SAMPLE.n4 < SAMPLE.n3 && one + other > NOTHING) {
      lit.add(Math.floor(index / SAMPLE.n4));
    }
  }
  return { largest, litPixels: lit.size };
};
