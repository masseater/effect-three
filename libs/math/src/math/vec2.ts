import { NOTHING, WHOLE, Y_OFFSET } from "@effect-three/numbers";

import type { Vec2 } from "#/types.ts";

export const vec2 = (x = NOTHING, y = NOTHING): Vec2 => ({ x, y });

export const vec2Add = (first: Vec2, second: Vec2): Vec2 => ({
  x: first.x + second.x,
  y: first.y + second.y,
});

export const vec2Sub = (first: Vec2, second: Vec2): Vec2 => ({
  x: first.x - second.x,
  y: first.y - second.y,
});

export const vec2Mul = (first: Vec2, second: Vec2): Vec2 => ({
  x: first.x * second.x,
  y: first.y * second.y,
});

export const vec2Scale = (value: Vec2, scalar: number): Vec2 => ({
  x: value.x * scalar,
  y: value.y * scalar,
});

export const vec2Dot = (first: Vec2, second: Vec2): number =>
  first.x * second.x + first.y * second.y;

export const vec2Cross = (first: Vec2, second: Vec2): number =>
  first.x * second.y - first.y * second.x;

export const vec2LengthSq = (value: Vec2): number => value.x * value.x + value.y * value.y;

export const vec2Length = (value: Vec2): number => Math.sqrt(vec2LengthSq(value));

export const vec2DistanceSq = (first: Vec2, second: Vec2): number =>
  vec2LengthSq(vec2Sub(first, second));

export const vec2Distance = (first: Vec2, second: Vec2): number =>
  Math.sqrt(vec2DistanceSq(first, second));

export const vec2ManhattanLength = (value: Vec2): number => Math.abs(value.x) + Math.abs(value.y);

export const vec2Normalize = (value: Vec2): Vec2 => {
  const len = vec2Length(value);
  if (len === NOTHING) {
    return vec2();
  }
  return vec2Scale(value, WHOLE / len);
};

export const vec2Lerp = (first: Vec2, second: Vec2, alpha: number): Vec2 => ({
  x: first.x + (second.x - first.x) * alpha,
  y: first.y + (second.y - first.y) * alpha,
});

export const vec2RotateAround = (value: Vec2, center: Vec2, angle: number): Vec2 => {
  const cosVal = Math.cos(angle);
  const sinVal = Math.sin(angle);
  const dx = value.x - center.x;
  const dy = value.y - center.y;
  return {
    x: dx * cosVal - dy * sinVal + center.x,
    y: dx * sinVal + dy * cosVal + center.y,
  };
};

export const vec2Angle = (value: Vec2): number => Math.atan2(-value.y, -value.x) + Math.PI;

export const vec2Negate = (value: Vec2): Vec2 => ({ x: -value.x, y: -value.y });

export const vec2Equals = (first: Vec2, second: Vec2): boolean =>
  first.x === second.x && first.y === second.y;

export const vec2ToArray = (value: Vec2): readonly [number, number] => [value.x, value.y];

export const vec2FromArray = (source: readonly number[], offset = NOTHING): Vec2 => ({
  x: source[offset] ?? NOTHING,
  y: source[offset + Y_OFFSET] ?? NOTHING,
});

export const vec2Min = (first: Vec2, second: Vec2): Vec2 => ({
  x: Math.min(first.x, second.x),
  y: Math.min(first.y, second.y),
});

export const vec2Max = (first: Vec2, second: Vec2): Vec2 => ({
  x: Math.max(first.x, second.x),
  y: Math.max(first.y, second.y),
});
