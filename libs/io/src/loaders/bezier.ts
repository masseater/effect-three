import { CUBIC_WEIGHT, STEP, TWICE, WHOLE } from "@effect-three/numbers";

import type { Vec2 } from "./contract.ts";

const sampleCurve = (
  steps: number,
  evalAt: (frac: number, inv: number) => Vec2,
): readonly Vec2[] => {
  const out: Vec2[] = [];
  for (let step = 1; step <= steps; step += STEP) {
    const frac = step / steps;
    out.push(evalAt(frac, WHOLE - frac));
  }
  return out;
};

export const sampleQuadBezier = (
  pts: readonly [Vec2, Vec2, Vec2],
  steps: number,
): readonly Vec2[] => {
  const [start, cp, end] = pts;
  return sampleCurve(steps, (frac, inv) => ({
    x: inv * inv * start.x + TWICE * inv * frac * cp.x + frac * frac * end.x,
    y: inv * inv * start.y + TWICE * inv * frac * cp.y + frac * frac * end.y,
  }));
};

export const sampleCubicBezier = (
  pts: readonly [Vec2, Vec2, Vec2, Vec2],
  steps: number,
): readonly Vec2[] => {
  const [start, c1, c2, end] = pts;
  return sampleCurve(steps, (frac, inv) => ({
    x:
      inv * inv * inv * start.x +
      CUBIC_WEIGHT * inv * inv * frac * c1.x +
      CUBIC_WEIGHT * inv * frac * frac * c2.x +
      frac * frac * frac * end.x,
    y:
      inv * inv * inv * start.y +
      CUBIC_WEIGHT * inv * inv * frac * c1.y +
      CUBIC_WEIGHT * inv * frac * frac * c2.y +
      frac * frac * frac * end.y,
  }));
};
