import { HALF, ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { Option } from "effect";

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

const pointInTriangle = (pt: Vec2, tri: readonly [Vec2, Vec2, Vec2]): boolean => {
  const [p0, p1, p2] = tri;
  const d1 = (pt.x - p1.x) * (p0.y - p1.y) - (p0.x - p1.x) * (pt.y - p1.y);
  const d2 = (pt.x - p2.x) * (p1.y - p2.y) - (p1.x - p2.x) * (pt.y - p2.y);
  const d3 = (pt.x - p0.x) * (p2.y - p0.y) - (p2.x - p0.x) * (pt.y - p0.y);
  const hasNeg = d1 < ZERO || d2 < ZERO || d3 < ZERO;
  const hasPos = d1 > ZERO || d2 > ZERO || d3 > ZERO;
  return !(hasNeg && hasPos);
};

const cross2 = (tri: readonly [Vec2, Vec2, Vec2]): number => {
  const [first, second, third] = tri;
  return (second.x - first.x) * (third.y - first.y) - (second.y - first.y) * (third.x - first.x);
};

const initContourIndices = (contour: readonly Vec2[]): number[] => {
  const count = contour.length;
  const indices: number[] = [];
  if (isClockWise(contour)) {
    for (let index = count - ONE; index >= ZERO; index -= ONE) {
      indices.push(index);
    }
    return indices;
  }
  for (let index = ZERO; index < count; index += ONE) {
    indices.push(index);
  }
  return indices;
};

const hasPointInsideTriangle = (
  contour: readonly Vec2[],
  indices: readonly number[],
  data: Readonly<{ face: Face; tri: readonly [Vec2, Vec2, Vec2] }>,
): boolean => {
  const [prevIdx, curIdx, nextIdx] = data.face;
  for (const testIdx of indices) {
    const isCorner = testIdx === prevIdx || testIdx === curIdx || testIdx === nextIdx;
    if (!isCorner && pointInTriangle(contour[testIdx] ?? vec2(), data.tri)) {
      return true;
    }
  }
  return false;
};

const earFaceAt = (indices: readonly number[], pos: number): Face => {
  const len = indices.length;
  return [
    indices[(pos + len - ONE) % len] ?? ZERO,
    indices[pos] ?? ZERO,
    indices[(pos + ONE) % len] ?? ZERO,
  ];
};

const isEarTip = (
  contour: readonly Vec2[],
  indices: readonly number[],
  pos: number,
): Option.Option<Face> => {
  const face = earFaceAt(indices, pos);
  const [prevIdx, curIdx, nextIdx] = face;
  const tri: readonly [Vec2, Vec2, Vec2] = [
    contour[prevIdx] ?? vec2(),
    contour[curIdx] ?? vec2(),
    contour[nextIdx] ?? vec2(),
  ];
  if (cross2(tri) <= ZERO) {
    return Option.none();
  }
  if (hasPointInsideTriangle(contour, indices, { face, tri })) {
    return Option.none();
  }
  return Option.some(face);
};

const findEar = (
  contour: readonly Vec2[],
  indices: readonly number[],
): Option.Option<Readonly<{ pos: number; face: Face }>> => {
  for (let pos = ZERO; pos < indices.length; pos += ONE) {
    const face = isEarTip(contour, indices, pos);
    if (Option.isSome(face)) {
      return Option.some({ pos, face: face.value });
    }
  }
  return Option.none();
};

const clipContourEars = (
  contour: readonly Vec2[],
  initialIndices: readonly number[],
): Readonly<{ faces: readonly Face[]; remaining: readonly number[] }> => {
  const remaining = [...initialIndices];
  const faces: Face[] = [];
  for (
    let guard = contour.length * contour.length;
    guard > ZERO && remaining.length > THREE;
    guard -= ONE
  ) {
    const ear = findEar(contour, remaining);
    if (Option.isNone(ear)) {
      break;
    }
    faces.push(ear.value.face);
    remaining.splice(ear.value.pos, ONE);
  }
  return { faces, remaining };
};

export const triangulateContour = (contour: readonly Vec2[]): readonly Face[] => {
  if (contour.length < THREE) {
    return [];
  }
  const { faces, remaining } = clipContourEars(contour, initContourIndices(contour));
  if (remaining.length === THREE) {
    return [...faces, [remaining[ZERO] ?? ZERO, remaining[ONE] ?? ZERO, remaining[TWO] ?? ZERO]];
  }
  return faces;
};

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
