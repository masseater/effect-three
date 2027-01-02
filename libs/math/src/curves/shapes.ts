import {
  LAST_OFFSET,
  MIDPOINT,
  NOTHING,
  STEP,
  TWICE,
  VEC3_SIZE,
  WHOLE,
} from "@effect-three/numbers";

import { vec2 } from "#/math/index.ts";
import type { Vec2 } from "#/types.ts";

import type { Face } from "./earcut-ring.ts";
import { earcutTriangulateShape } from "./earcut.ts";

export const shapeArea = (contour: readonly Vec2[]): number => {
  const count = contour.length;
  let area = 0;
  for (let cur = 0, prev = count - LAST_OFFSET; cur < count; prev = cur, cur += STEP) {
    const first = contour[prev] ?? vec2();
    const second = contour[cur] ?? vec2();
    area += first.x * second.y - second.x * first.y;
  }
  return area * MIDPOINT;
};

export const isClockWise = (points: readonly Vec2[]): boolean => shapeArea(points) < NOTHING;

export const triangulateShape = (
  contour: readonly Vec2[],
  holes: readonly (readonly Vec2[])[] = [],
): readonly Face[] => earcutTriangulateShape(contour, holes);

export const trefoilKnotPoint = (
  param: number,
  scale = WHOLE,
): Readonly<{ x: number; y: number; zz: number }> => {
  const angle = param * Math.PI * TWICE;
  return {
    x: (Math.sin(angle) + TWICE * Math.sin(TWICE * angle)) * scale,
    y: (Math.cos(angle) - TWICE * Math.cos(TWICE * angle)) * scale,
    zz: -Math.sin(VEC3_SIZE * angle) * scale,
  };
};
