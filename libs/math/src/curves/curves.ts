import {
  CUBIC_WEIGHT,
  LAST_OFFSET,
  MIDPOINT,
  NOTHING,
  NO_ITEMS,
  PAIR_SIZE,
  STEP,
  TWICE,
  TWO_PI,
  WHOLE,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Number as EffNumber } from "effect";

import { vec2, vec3, vec3Add, vec3Sub } from "#/math/index.ts";
import type { Vec2, Vec3 } from "#/types.ts";

/** @hime5 effect-three.curves.curves.catmull-alpha */
const CENTRIPETAL_ALPHA = 0.5;

/** @hime5 effect-three.curves.curves.catmull-eps */
const CATMULL_EPS = 1e-4;

/** @hime5 effect-three.curves.curves.scalar-quad */
type ScalarQuad = readonly [number, number, number, number];

const cubicPoly = (coeffs: ScalarQuad, weight: number): number => {
  const [c0, c1, c2, c3] = coeffs;
  const w2 = weight * weight;
  const w3 = w2 * weight;
  return c0 + c1 * weight + c2 * w2 + c3 * w3;
};

const nonUniformCatmull = (
  vals: ScalarQuad,
  dts: readonly [number, number, number],
  param: number,
): number => {
  const [p0, p1, p2, p3] = vals;
  const [dt0, dt1, dt2] = dts;
  const t1 = ((p1 - p0) / dt0 - (p2 - p0) / (dt0 + dt1) + (p2 - p1) / dt1) * dt1;
  const t2 = ((p2 - p1) / dt1 - (p3 - p1) / (dt1 + dt2) + (p3 - p2) / dt2) * dt1;
  const c2 = -CUBIC_WEIGHT * p1 + CUBIC_WEIGHT * p2 - TWICE * t1 - t2;
  const c3 = TWICE * p1 - TWICE * p2 + t1 + t2;
  return cubicPoly([p1, t1, c2, c3], param);
};

const catmullRomValue = (vals: ScalarQuad, param: number, tension = MIDPOINT): number => {
  const [p0, p1, p2, p3] = vals;
  const v0 = (p2 - p0) * tension;
  const v1 = (p3 - p1) * tension;
  const w2 = param * param;
  const w3 = w2 * param;
  return (
    (TWICE * p1 - TWICE * p2 + v0 + v1) * w3 +
    (-CUBIC_WEIGHT * p1 + CUBIC_WEIGHT * p2 - TWICE * v0 - v1) * w2 +
    v0 * param +
    p1
  );
};

export const lineCurve2Point = (start: Vec2, end: Vec2, param: number): Vec2 => {
  if (param === WHOLE) {
    return vec2(end.x, end.y);
  }
  return {
    x: start.x + (end.x - start.x) * param,
    y: start.y + (end.y - start.y) * param,
  };
};

export const lineCurve3Point = (start: Vec3, end: Vec3, param: number): Vec3 => {
  if (param === WHOLE) {
    return end;
  }
  return {
    x: start.x + (end.x - start.x) * param,
    y: start.y + (end.y - start.y) * param,
    zz: start.zz + (end.zz - start.zz) * param,
  };
};

const quadBezier = (param: number, vals: readonly [number, number, number]): number => {
  const [p0, p1, p2] = vals;
  const inv = WHOLE - param;
  return inv * inv * p0 + TWICE * inv * param * p1 + param * param * p2;
};

const cubicBezier = (param: number, vals: ScalarQuad): number => {
  const [p0, p1, p2, p3] = vals;
  const inv = WHOLE - param;
  return (
    inv * inv * inv * p0 +
    CUBIC_WEIGHT * inv * inv * param * p1 +
    CUBIC_WEIGHT * inv * param * param * p2 +
    param * param * param * p3
  );
};

export const quadraticBezier2Point = (points: readonly [Vec2, Vec2, Vec2], param: number): Vec2 => {
  const [p0, p1, p2] = points;
  return {
    x: quadBezier(param, [p0.x, p1.x, p2.x]),
    y: quadBezier(param, [p0.y, p1.y, p2.y]),
  };
};

export const quadraticBezier3Point = (points: readonly [Vec3, Vec3, Vec3], param: number): Vec3 => {
  const [p0, p1, p2] = points;
  return {
    x: quadBezier(param, [p0.x, p1.x, p2.x]),
    y: quadBezier(param, [p0.y, p1.y, p2.y]),
    zz: quadBezier(param, [p0.zz, p1.zz, p2.zz]),
  };
};

export const cubicBezier2Point = (
  points: readonly [Vec2, Vec2, Vec2, Vec2],
  param: number,
): Vec2 => {
  const [p0, p1, p2, p3] = points;
  return {
    x: cubicBezier(param, [p0.x, p1.x, p2.x, p3.x]),
    y: cubicBezier(param, [p0.y, p1.y, p2.y, p3.y]),
  };
};

export const cubicBezier3Point = (
  points: readonly [Vec3, Vec3, Vec3, Vec3],
  param: number,
): Vec3 => {
  const [p0, p1, p2, p3] = points;
  return {
    x: cubicBezier(param, [p0.x, p1.x, p2.x, p3.x]),
    y: cubicBezier(param, [p0.y, p1.y, p2.y, p3.y]),
    zz: cubicBezier(param, [p0.zz, p1.zz, p2.zz, p3.zz]),
  };
};

const wrapFullTurn = (rawDelta: number): number => {
  let delta = rawDelta;
  while (delta < NOTHING) {
    delta += TWO_PI;
  }
  while (delta > TWO_PI) {
    delta -= TWO_PI;
  }
  return delta;
};

const adjustClockwiseDelta = (delta: number): number => {
  if (delta === TWO_PI) {
    return -TWO_PI;
  }
  return delta - TWO_PI;
};

const ellipseDeltaAngle = (startAngle: number, endAngle: number, clockwise: boolean): number => {
  const raw = endAngle - startAngle;
  const same = Math.abs(raw) < Number.EPSILON;
  let delta = wrapFullTurn(raw);
  if (delta < Number.EPSILON && same) {
    return NOTHING;
  }
  if (delta < Number.EPSILON) {
    delta = TWO_PI;
  }
  if (clockwise && !same) {
    return adjustClockwiseDelta(delta);
  }
  return delta;
};

const rotateEllipsePoint = (
  raw: Vec2,
  options: Readonly<{ centerX: number; centerY: number; rotation: number }>,
): Vec2 => {
  const cosR = Math.cos(options.rotation);
  const sinR = Math.sin(options.rotation);
  const tx = raw.x - options.centerX;
  const ty = raw.y - options.centerY;
  return vec2(tx * cosR - ty * sinR + options.centerX, tx * sinR + ty * cosR + options.centerY);
};

export const ellipseCurvePoint = (
  options: Readonly<{
    centerX: number;
    centerY: number;
    radiusX: number;
    radiusY: number;
    startAngle: number;
    endAngle: number;
    clockwise: boolean;
    rotation: number;
  }>,
  param: number,
): Vec2 => {
  const angle =
    options.startAngle +
    param * ellipseDeltaAngle(options.startAngle, options.endAngle, options.clockwise);
  const raw = vec2(
    options.centerX + options.radiusX * Math.cos(angle),
    options.centerY + options.radiusY * Math.sin(angle),
  );
  if (options.rotation === NOTHING) {
    return raw;
  }
  return rotateEllipsePoint(raw, options);
};

const clampedIndex = (index: number, count: number): number =>
  EffNumber.clamp(index, { minimum: 0, maximum: count - LAST_OFFSET });

const clampedPoint2 = (points: readonly Vec2[], index: number, fallback: Vec2): Vec2 =>
  points[clampedIndex(index, points.length)] ?? fallback;

const splineCtrl = (points: readonly Vec2[], index: number): readonly [Vec2, Vec2, Vec2, Vec2] => {
  const p0 = clampedPoint2(points, index - STEP, vec2());
  const p1 = clampedPoint2(points, index, p0);
  const p2 = clampedPoint2(points, index + STEP, p1);
  return [p0, p1, p2, clampedPoint2(points, index + Z_OFFSET, p2)];
};

export const splineCurve2Point = (points: readonly Vec2[], param: number): Vec2 => {
  const count = points.length;
  if (count === NO_ITEMS) {
    return vec2();
  }
  const scaled = (count - LAST_OFFSET) * param;
  const index = Math.floor(scaled);
  const [p0, p1, p2, p3] = splineCtrl(points, index);
  const weight = scaled - index;
  return vec2(
    catmullRomValue([p0.x, p1.x, p2.x, p3.x], weight),
    catmullRomValue([p0.y, p1.y, p2.y, p3.y], weight),
  );
};

const extrapolateEdge = (first: Vec3, second: Vec3): Vec3 => vec3Add(vec3Sub(first, second), first);

const pointAt = (points: readonly Vec3[], idx: number, fallback = vec3()): Vec3 =>
  points[idx] ?? fallback;

const extrapolateFrom = (points: readonly Vec3[], anchorIdx: number, neighborIdx: number): Vec3 => {
  const anchor = pointAt(points, anchorIdx);
  return extrapolateEdge(anchor, pointAt(points, neighborIdx, anchor));
};

const pickCurvePoint = (points: readonly Vec3[], raw: number, closed: boolean): Vec3 => {
  const count = points.length;
  if (closed) {
    return pointAt(points, (raw + count) % count);
  }
  if (raw < NOTHING) {
    return extrapolateFrom(points, NOTHING, WHOLE);
  }
  if (raw >= count) {
    return extrapolateFrom(points, count - LAST_OFFSET, count - PAIR_SIZE);
  }
  return pointAt(points, raw);
};

const vec3DistSq = (first: Vec3, second: Vec3): number => {
  const delta = vec3Sub(first, second);
  return delta.x * delta.x + delta.y * delta.y + delta.zz * delta.zz;
};

const clampDt = (value: number, fallback: number): number => {
  if (value < CATMULL_EPS) {
    return fallback;
  }
  return value;
};

const catmullDts = (
  pts: readonly [Vec3, Vec3, Vec3, Vec3],
  pow: number,
): readonly [number, number, number] => {
  const [p0, p1, p2, p3] = pts;
  const dt1 = clampDt(vec3DistSq(p1, p2) ** pow, WHOLE);
  return [clampDt(vec3DistSq(p0, p1) ** pow, dt1), dt1, clampDt(vec3DistSq(p2, p3) ** pow, dt1)];
};

const segmentCountOf = (count: number, closed: boolean): number => {
  if (closed) {
    return count;
  }
  return count - LAST_OFFSET;
};

const resolveCatmullSegment = (
  count: number,
  param: number,
  closed: boolean,
): Readonly<{ index: number; weight: number }> => {
  const segCount = segmentCountOf(count, closed);
  const scaled = segCount * param;
  const index = Math.floor(scaled);
  const weight = scaled - index;
  if (closed && index <= NOTHING) {
    return { index: index + (Math.floor(Math.abs(index) / count) + STEP) * count, weight };
  }
  if (!closed && weight === NOTHING && index === segCount) {
    return { index: segCount - LAST_OFFSET, weight: 1 };
  }
  return { index, weight };
};

/** @hime5 effect-three.curves.curves.catmull-curve-type */
type CatmullCurveType = "centripetal" | "chordal" | "catmullrom";

/** @hime5 effect-three.curves.curves.catmull-options */
interface CatmullOptions {
  readonly closed?: boolean;
  readonly curveType?: CatmullCurveType;
  readonly tension?: number;
}

const evalCatmullVec3 = (
  ctrl: readonly [Vec3, Vec3, Vec3, Vec3],
  weight: number,
  { curveType = "centripetal", tension = MIDPOINT }: CatmullOptions,
): Vec3 => {
  const [p0, p1, p2, p3] = ctrl;
  if (curveType === "catmullrom") {
    return vec3(
      catmullRomValue([p0.x, p1.x, p2.x, p3.x], weight, tension),
      catmullRomValue([p0.y, p1.y, p2.y, p3.y], weight, tension),
      catmullRomValue([p0.zz, p1.zz, p2.zz, p3.zz], weight, tension),
    );
  }
  let pow = CENTRIPETAL_ALPHA * MIDPOINT;
  if (curveType === "chordal") {
    pow = MIDPOINT;
  }
  const dts = catmullDts(ctrl, pow);
  return vec3(
    nonUniformCatmull([p0.x, p1.x, p2.x, p3.x], dts, weight),
    nonUniformCatmull([p0.y, p1.y, p2.y, p3.y], dts, weight),
    nonUniformCatmull([p0.zz, p1.zz, p2.zz, p3.zz], dts, weight),
  );
};

export const catmullRomCurve3Point = (
  points: readonly Vec3[],
  param: number,
  options: CatmullOptions = {},
): Vec3 => {
  const count = points.length;
  if (count === NO_ITEMS) {
    return vec3();
  }
  const closed = options.closed ?? false;
  const { index, weight } = resolveCatmullSegment(count, param, closed);
  const ctrl: readonly [Vec3, Vec3, Vec3, Vec3] = [
    pickCurvePoint(points, index - STEP, closed),
    pickCurvePoint(points, index, closed),
    pickCurvePoint(points, index + STEP, closed),
    pickCurvePoint(points, index + Z_OFFSET, closed),
  ];
  return evalCatmullVec3(ctrl, weight, options);
};
