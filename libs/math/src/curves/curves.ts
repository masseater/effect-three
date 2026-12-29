import { HALF, ONE, THREE, TWO, TWO_PI, ZERO } from "@effect-three/core/numbers";
import { Number as EffNumber } from "effect";

import { vec2, vec3, vec3Add, vec3Distance, vec3Sub } from "#/math/index.ts";
import type { Vec2, Vec3 } from "#/types.ts";

/** @hime5 effect-three.curves.curves.catmull-alpha */
const CENTRIPETAL_ALPHA = 0.5;

/** @hime5 effect-three.curves.curves.catmull-eps */
const CATMULL_EPS = 1e-4;

/** @hime5 effect-three.curves.curves.default-divisions */
const DEFAULT_DIVISIONS = 200;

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
  const c2 = -THREE * p1 + THREE * p2 - TWO * t1 - t2;
  const c3 = TWO * p1 - TWO * p2 + t1 + t2;
  return cubicPoly([p1, t1, c2, c3], param);
};

const catmullRomValue = (vals: ScalarQuad, param: number): number => {
  const [p0, p1, p2, p3] = vals;
  const v0 = (p2 - p0) * HALF;
  const v1 = (p3 - p1) * HALF;
  const w2 = param * param;
  const w3 = w2 * param;
  return (
    (TWO * p1 - TWO * p2 + v0 + v1) * w3 +
    (-THREE * p1 + THREE * p2 - TWO * v0 - v1) * w2 +
    v0 * param +
    p1
  );
};

export const lineCurve2Point = (start: Vec2, end: Vec2, param: number): Vec2 => ({
  x: start.x + (end.x - start.x) * param,
  y: start.y + (end.y - start.y) * param,
});

export const lineCurve3Point = (start: Vec3, end: Vec3, param: number): Vec3 => ({
  x: start.x + (end.x - start.x) * param,
  y: start.y + (end.y - start.y) * param,
  zz: start.zz + (end.zz - start.zz) * param,
});

const quadBezier = (param: number, vals: readonly [number, number, number]): number => {
  const [p0, p1, p2] = vals;
  const inv = ONE - param;
  return inv * inv * p0 + TWO * inv * param * p1 + param * param * p2;
};

const cubicBezier = (param: number, vals: ScalarQuad): number => {
  const [p0, p1, p2, p3] = vals;
  const inv = ONE - param;
  return (
    inv * inv * inv * p0 +
    THREE * inv * inv * param * p1 +
    THREE * inv * param * param * p2 +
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
  while (delta < ZERO) {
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
    return ZERO;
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
  if (options.rotation === ZERO) {
    return raw;
  }
  return rotateEllipsePoint(raw, options);
};

const clampedIndex = (index: number, count: number): number =>
  EffNumber.clamp(index, { minimum: ZERO, maximum: count - ONE });

const clampedPoint2 = (points: readonly Vec2[], index: number, fallback: Vec2): Vec2 =>
  points[clampedIndex(index, points.length)] ?? fallback;

const splineCtrl = (points: readonly Vec2[], index: number): readonly [Vec2, Vec2, Vec2, Vec2] => {
  const p0 = clampedPoint2(points, index - ONE, vec2());
  const p1 = clampedPoint2(points, index, p0);
  const p2 = clampedPoint2(points, index + ONE, p1);
  return [p0, p1, p2, clampedPoint2(points, index + TWO, p2)];
};

export const splineCurve2Point = (points: readonly Vec2[], param: number): Vec2 => {
  const count = points.length;
  if (count === ZERO) {
    return vec2();
  }
  const scaled = (count - ONE) * param;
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
  if (raw < ZERO) {
    return extrapolateFrom(points, ZERO, ONE);
  }
  if (raw >= count) {
    return extrapolateFrom(points, count - ONE, count - TWO);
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
  const dt1 = clampDt(vec3DistSq(p1, p2) ** pow, ONE);
  return [clampDt(vec3DistSq(p0, p1) ** pow, dt1), dt1, clampDt(vec3DistSq(p2, p3) ** pow, dt1)];
};

const segmentCountOf = (count: number, closed: boolean): number => {
  if (closed) {
    return count;
  }
  return count - ONE;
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
  if (closed && index <= ZERO) {
    return { index: index + (Math.floor(Math.abs(index) / count) + ONE) * count, weight };
  }
  if (!closed && weight === ZERO && index === segCount) {
    return { index: segCount - ONE, weight: ONE };
  }
  return { index, weight };
};

/** @hime5 effect-three.curves.curves.catmull-curve-type */
type CatmullCurveType = "centripetal" | "chordal" | "catmullrom";

const evalCatmullVec3 = (
  ctrl: readonly [Vec3, Vec3, Vec3, Vec3],
  weight: number,
  curveType: CatmullCurveType,
): Vec3 => {
  const [p0, p1, p2, p3] = ctrl;
  if (curveType === "catmullrom") {
    return vec3(
      catmullRomValue([p0.x, p1.x, p2.x, p3.x], weight),
      catmullRomValue([p0.y, p1.y, p2.y, p3.y], weight),
      catmullRomValue([p0.zz, p1.zz, p2.zz, p3.zz], weight),
    );
  }
  let pow = CENTRIPETAL_ALPHA * HALF;
  if (curveType === "chordal") {
    pow = HALF;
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
  options: Readonly<{
    closed?: boolean;
    curveType?: CatmullCurveType;
  }> = {},
): Vec3 => {
  const count = points.length;
  if (count === ZERO) {
    return vec3();
  }
  const closed = options.closed ?? false;
  const { index, weight } = resolveCatmullSegment(count, param, closed);
  const ctrl: readonly [Vec3, Vec3, Vec3, Vec3] = [
    pickCurvePoint(points, index - ONE, closed),
    pickCurvePoint(points, index, closed),
    pickCurvePoint(points, index + ONE, closed),
    pickCurvePoint(points, index + TWO, closed),
  ];
  return evalCatmullVec3(ctrl, weight, options.curveType ?? "centripetal");
};

export const curveArcLengths = (
  sample: (param: number) => Vec3,
  divisions = DEFAULT_DIVISIONS,
): readonly number[] => {
  const lengths: number[] = [ZERO];
  let last = sample(ZERO);
  let total = ZERO;
  for (let step = ONE; step <= divisions; step += ONE) {
    const current = sample(step / divisions);
    total += vec3Distance(current, last);
    lengths.push(total);
    last = current;
  }
  return lengths;
};
