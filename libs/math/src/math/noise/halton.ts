import { NOTHING, STEP, WHOLE } from "@effect-three/numbers";
import { Array as EffArray } from "effect";

export const halton = (index: number, base: number): number => {
  let fraction = WHOLE;
  let sum = 0;
  for (let rest = index; rest > NOTHING; rest = Math.floor(rest / base)) {
    fraction /= base;
    sum += fraction * (rest % base);
  }
  return sum;
};

export const haltonSequence = (
  baseX: number,
  baseY: number,
  length: number,
): readonly (readonly [number, number])[] => {
  if (length <= NOTHING) {
    return [];
  }
  return EffArray.makeBy(length, (index) => [
    halton(index + STEP, baseX),
    halton(index + STEP, baseY),
  ]);
};
