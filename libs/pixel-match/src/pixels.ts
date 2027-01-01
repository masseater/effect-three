import {
  BYTE_MAX,
  FOUR,
  LINEAR_TO_SRGB_THRESHOLD,
  ONE,
  SRGB_GAMMA,
  SRGB_OFFSET,
  SRGB_SCALE,
  SRGB_SLOPE,
  THREE,
  ZERO,
} from "@effect-three/core/numbers";
import { Array as EffArray, Effect, Number as EffNumber, Predicate } from "effect";

/** @hime5 effect-three.pixel-match.frame-size */
export const FRAME_SIZE = 96;

/** @hime5 effect-three.pixel-match.difference */
export interface PixelDifference {
  readonly largest: number;
  readonly litPixels: number;
}

export const encodeSrgbByte = (linear: number): number => {
  const value = EffNumber.clamp(linear, { minimum: ZERO, maximum: ONE });
  if (value <= LINEAR_TO_SRGB_THRESHOLD) {
    return Math.round(value * SRGB_SLOPE * BYTE_MAX);
  }
  return Math.round((SRGB_SCALE * value ** (ONE / SRGB_GAMMA) - SRGB_OFFSET) * BYTE_MAX);
};

export const readCanvas = (canvas: HTMLCanvasElement): Effect.Effect<Uint8ClampedArray> =>
  Effect.gen(function* read() {
    const bitmap = yield* Effect.promise(() => createImageBitmap(canvas));
    const context = new OffscreenCanvas(FRAME_SIZE, FRAME_SIZE).getContext("2d");
    if (Predicate.isNull(context)) {
      return yield* Effect.die("the 2d context is missing");
    }
    context.drawImage(bitmap, ZERO, ZERO);
    return context.getImageData(ZERO, ZERO, FRAME_SIZE, FRAME_SIZE).data;
  });

export const comparePixels = (
  first: ArrayLike<number>,
  second: ArrayLike<number>,
): PixelDifference => {
  let largest = ZERO;
  const lit = new Set<number>();
  for (const index of EffArray.range(ZERO, FRAME_SIZE * FRAME_SIZE * FOUR - ONE)) {
    const one = first[index] ?? ZERO;
    const other = second[index] ?? ZERO;
    largest = Math.max(largest, Math.abs(one - other));
    if (index % FOUR < THREE && one + other > ZERO) {
      lit.add(Math.floor(index / FOUR));
    }
  }
  return { largest, litPixels: lit.size };
};
