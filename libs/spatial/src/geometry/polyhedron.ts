import { HALF, ONE, THREE, TWO, TWO_PI, ZERO } from "@effect-three/core/numbers";
import { vec2, vec3, vec3Add, vec3Lerp, vec3Normalize, vec3Scale } from "@effect-three/math/math";
import { Array as EffArray, Option, pipe } from "effect";

import type { BufferGeometry, Vec2, Vec3 } from "#/types.ts";

import { computeVertexNormals } from "./attributes.ts";
import { patchGeometry } from "./surface.ts";

/** @hime5 effect-three.geometry.polyhedron.seam */
const SEAM = { right: 0.9, left: 0.1, wrapped: 0.2 } as const;

/** @hime5 effect-three.geometry.polyhedron.triangle */
type TrianglePoints = readonly [Vec3, Vec3, Vec3];

const pointRow = (start: Vec3, end: Vec3, count: number): readonly Vec3[] =>
  EffArray.makeBy(count + ONE, (step) => vec3Lerp(start, end, step / Math.max(ONE, count)));

const splitFace = ([first, second, third]: TrianglePoints, columns: number): readonly Vec3[] => {
  const rows = EffArray.map(EffArray.range(ZERO, columns), (row) =>
    pointRow(
      vec3Lerp(first, third, row / columns),
      vec3Lerp(second, third, row / columns),
      columns - row,
    ),
  );
  const points: Vec3[] = [];
  for (const [near, far] of EffArray.zip(rows, rows.slice(ONE))) {
    for (const [index, apex] of far.entries()) {
      const left = near[index] ?? apex;
      const right = near[index + ONE] ?? apex;
      const inverted = EffArray.flatMap((next: Vec3) => [right, next, apex]);
      points.push(right, apex, left, ...inverted(far.slice(index + ONE, index + TWO)));
    }
  }
  return points;
};

const azimuth = (point: Vec3): number => Math.atan2(point.zz, -point.x);

const sphericalUv = (point: Vec3, middle: number): Vec2 => {
  const rise = Math.atan2(-point.y, Math.hypot(point.x, point.zz));
  const height = ONE - (rise / Math.PI + HALF);
  if (point.x === ZERO && point.zz === ZERO) {
    return vec2(middle / TWO_PI + HALF, height);
  }
  const around = azimuth(point) / TWO / Math.PI + HALF;
  if (middle < ZERO && around === ONE) {
    return vec2(ZERO, height);
  }
  return vec2(around, height);
};

const unwrapSeam = (uvs: readonly Vec2[]): readonly Vec2[] => {
  const reachesRight = pipe(
    uvs,
    EffArray.some(({ x }) => x > SEAM.right),
  );
  const reachesLeft = pipe(
    uvs,
    EffArray.some(({ x }) => x < SEAM.left),
  );
  if (!reachesRight || !reachesLeft) {
    return uvs;
  }
  return EffArray.map((uv: Vec2) => {
    if (uv.x < SEAM.wrapped) {
      return vec2(uv.x + ONE, uv.y);
    }
    return uv;
  })(uvs);
};

const faceUvs = (corners: readonly Vec3[]): readonly Vec2[] => {
  const middle = azimuth(EffArray.reduce(corners, vec3(), vec3Add));
  return unwrapSeam(EffArray.map((corner: Vec3) => sphericalUv(corner, middle))(corners));
};

const pointAt = (vertices: readonly number[], index: number): Vec3 => {
  const [x = ZERO, y = ZERO, zz = ZERO] = vertices.slice(index * THREE, (index + ONE) * THREE);
  return vec3(x, y, zz);
};

const placeCorners = (
  vertices: readonly number[],
  indices: readonly number[],
  { radius, detail }: Readonly<{ radius: number; detail: number }>,
): readonly Vec3[] => {
  const corners = EffArray.map((index: number) => pointAt(vertices, index))(indices);
  const points: Vec3[] = [];
  for (const face of EffArray.chunksOf(corners, THREE)) {
    const [first, second = vec3(), third = vec3()] = face;
    points.push(...splitFace([first, second, third], detail + ONE));
  }
  return EffArray.map((point: Vec3) => vec3Scale(vec3Normalize(point), radius))(points);
};

export const polyhedronGeometry = (
  vertices: readonly number[],
  indices: readonly number[],
  { radius = ONE, detail = ZERO }: Readonly<{ radius?: number; detail?: number }> = {},
): BufferGeometry => {
  const placed = placeCorners(vertices, indices, { radius, detail });
  const uvs = EffArray.flatMap(faceUvs)(EffArray.chunksOf(placed, THREE));
  const corners = EffArray.zipWith(placed, uvs, (position, uv) => ({
    position,
    normal: vec3Normalize(position),
    uv,
  }));
  const indexed = patchGeometry({ vertices: corners, indices: [] });
  const geometry: BufferGeometry = { ...indexed, index: Option.none() };
  if (detail === ZERO) {
    return computeVertexNormals(geometry);
  }
  return geometry;
};
