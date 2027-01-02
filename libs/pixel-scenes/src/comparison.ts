import { Array as EffArray } from "effect";

import { ALL_CASES } from "./all-cases.ts";
import type { SurfaceCase } from "./scenes.ts";

export { comparePixels } from "./pixels.ts";
export { renderAll } from "./scenes.ts";

export const sceneBatches = (size: number): readonly (readonly SurfaceCase[])[] =>
  EffArray.chunksOf(ALL_CASES, size);
