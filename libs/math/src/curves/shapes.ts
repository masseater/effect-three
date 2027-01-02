import { HALF, ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";

import { vec2 } from "#/math/index.ts";
import type { Vec2 } from "#/types.ts";

import type { Face } from "./earcut-ring.ts";
import { earcutTriangulateShape } from "./earcut.ts";

export const shapeArea = (contour: readonly Vec2[]): number => {
  const count = contour.length;
  let area = ZERO;
  for (let cur = ZERO, prev = count - ONE; cur < count; prev = cur, cur += ONE) {
    const first = contour[prev] ?? vec2();
    const second = contour[cur] ?? vec2();
    area += first.x * second.y - second.x * first.y;
  }
  return area * HALF;
};

export const isClockWise = (points: readonly Vec2[]): boolean => shapeArea(points) < ZERO;

export const triangulateShape = (
  contour: readonly Vec2[],
  holes: readonly (readonly Vec2[])[] = [],
): readonly Face[] => earcutTriangulateShape(contour, holes);

export const trefoilKnotPoint = (
  param: number,
  scale = ONE,
): Readonly<{ x: number; y: number; zz: number }> => {
  const angle = param * Math.PI * TWO;
  return {
    x: (Math.sin(angle) + TWO * Math.sin(TWO * angle)) * scale,
    y: (Math.cos(angle) - TWO * Math.cos(TWO * angle)) * scale,
    zz: -Math.sin(THREE * angle) * scale,
  };
};
