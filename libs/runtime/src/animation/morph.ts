import { NOTHING } from "@effect-three/numbers";
import { Array as EffArray, Number as EffNumber } from "effect";

export const evaluateMorphTargets = (
  basePositions: Float32Array,
  morphTargets: readonly Float32Array[],
  influences: readonly number[],
): Float32Array =>
  basePositions.map((base, index) => {
    const offsets = EffArray.map(
      (target: Float32Array, slot) =>
        ((target[index] ?? NOTHING) - base) * (influences[slot] ?? NOTHING),
    )(morphTargets);
    return base + EffNumber.sumAll(offsets);
  });
