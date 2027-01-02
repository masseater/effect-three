import { vec2, vec3, vec3Add, vec3Lerp, vec3Normalize, vec3Scale } from "@effect-three/math/math";
import {
  MIDPOINT,
  NOTHING,
  STEP,
  TRIANGLE_CORNERS,
  TWICE,
  TWO_PI,
  VEC3_SIZE,
  WHOLE,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Array as EffArray, Option, pipe } from "effect";

import { computeVertexNormals } from "#/geometry/attributes.ts";
import { patchGeometry } from "#/geometry/surface.ts";
import type { BufferGeometry, Vec2, Vec3 } from "#/types.ts";

/** @hime5 effect-three.geometry.polyhedron.seam */
const SEAM = { right: 0.9, left: 0.1, wrapped: 0.2 } as const;

/** @hime5 effect-three.geometry.polyhedron.triangle */
type TrianglePoints = readonly [Vec3, Vec3, Vec3];

const pointRow = (start: Vec3, end: Vec3, count: number): readonly Vec3[] =>
  EffArray.makeBy(count + STEP, (step) => vec3Lerp(start, end, step / Math.max(WHOLE, count)));

const splitFace = ([first, second, third]: TrianglePoints, columns: number): readonly Vec3[] => {
  const rows = EffArray.map(EffArray.range(NOTHING, columns), (row) =>
    pointRow(
      vec3Lerp(first, third, row / columns),
      vec3Lerp(second, third, row / columns),
      columns - row,
    ),
  );
  const points: Vec3[] = [];
  for (const [near, far] of EffArray.zip(rows, rows.slice(WHOLE))) {
    for (const [index, apex] of far.entries()) {
      const left = near[index] ?? apex;
      const right = near[index + Y_OFFSET] ?? apex;
      const inverted = EffArray.flatMap((next: Vec3) => [right, next, apex]);
      points.push(right, apex, left, ...inverted(far.slice(index + STEP, index + Z_OFFSET)));
    }
  }
  return points;
};

const azimuth = (point: Vec3): number => Math.atan2(point.zz, -point.x);

const sphericalUv = (point: Vec3, middle: number): Vec2 => {
  const rise = Math.atan2(-point.y, Math.hypot(point.x, point.zz));
  const height = WHOLE - (rise / Math.PI + MIDPOINT);
  if (point.x === NOTHING && point.zz === NOTHING) {
    return vec2(middle / TWO_PI + MIDPOINT, height);
  }
  const around = azimuth(point) / TWICE / Math.PI + MIDPOINT;
  if (middle < NOTHING && around === WHOLE) {
    return vec2(NOTHING, height);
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
      return vec2(uv.x + STEP, uv.y);
    }
    return uv;
  })(uvs);
};

const faceUvs = (corners: readonly Vec3[]): readonly Vec2[] => {
  const middle = azimuth(EffArray.reduce(corners, vec3(), vec3Add));
  return unwrapSeam(EffArray.map((corner: Vec3) => sphericalUv(corner, middle))(corners));
};

const pointAt = (vertices: readonly number[], index: number): Vec3 => {
  const [x = NOTHING, y = NOTHING, zz = NOTHING] = vertices.slice(
    index * VEC3_SIZE,
    (index + STEP) * VEC3_SIZE,
  );
  return vec3(x, y, zz);
};

const placeCorners = (
  vertices: readonly number[],
  indices: readonly number[],
  { radius, detail }: Readonly<{ radius: number; detail: number }>,
): readonly Vec3[] => {
  const corners = EffArray.map((index: number) => pointAt(vertices, index))(indices);
  const points: Vec3[] = [];
  for (const face of EffArray.chunksOf(corners, TRIANGLE_CORNERS)) {
    const [first, second = vec3(), third = vec3()] = face;
    points.push(...splitFace([first, second, third], detail + STEP));
  }
  return EffArray.map((point: Vec3) => vec3Scale(vec3Normalize(point), radius))(points);
};

export const polyhedronGeometry = (
  vertices: readonly number[],
  indices: readonly number[],
  { radius = WHOLE, detail = NOTHING }: Readonly<{ radius?: number; detail?: number }> = {},
): BufferGeometry => {
  const placed = placeCorners(vertices, indices, { radius, detail });
  const uvs = EffArray.flatMap(faceUvs)(EffArray.chunksOf(placed, TRIANGLE_CORNERS));
  const corners = EffArray.zipWith(placed, uvs, (position, uv) => ({
    position,
    normal: vec3Normalize(position),
    uv,
  }));
  const indexed = patchGeometry({ vertices: corners, indices: [] });
  const geometry: BufferGeometry = { ...indexed, index: Option.none() };
  if (detail === NOTHING) {
    return computeVertexNormals(geometry);
  }
  return geometry;
};
