import { Array as EffArray, Predicate, pipe } from "effect";

import { ALL_CASES } from "./all-cases.ts";
import { wantsSmoothing } from "./scenes.ts";
import type { SurfaceCase } from "./scenes.ts";

export { comparePixels } from "./pixels.ts";
export { renderAll } from "./scenes.ts";

export const sceneBatches = (size: number): readonly (readonly SurfaceCase[])[] => {
  const plain = pipe(ALL_CASES, EffArray.filter(Predicate.not(wantsSmoothing)));
  const smoothed = pipe(ALL_CASES, EffArray.filter(wantsSmoothing));
  return [...EffArray.chunksOf(plain, size), ...EffArray.chunksOf(smoothed, size)];
};
