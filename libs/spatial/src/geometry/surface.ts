import { STEP, VEC2_SIZE, VEC3_SIZE, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Option } from "effect";

import type { BufferGeometry, GeometryGroup, Vec2, Vec3 } from "#/types.ts";

import { bufferAttribute, bufferGeometry, withBounds } from "./mesh-helpers.ts";

/** @hime5 effect-three.geometry.surface.vertex */
export interface SurfaceVertex {
  readonly position: Vec3;
  readonly normal: Vec3;
  readonly uv: Vec2;
}

/** @hime5 effect-three.geometry.surface.patch */
export interface SurfacePatch {
  readonly vertices: readonly SurfaceVertex[];
  readonly indices: readonly number[];
}

/** @hime5 effect-three.geometry.surface.grid */
interface SurfaceGrid {
  readonly rows: number;
  readonly columns: number;
}

/** @hime5 effect-three.geometry.surface.cell */
interface SurfaceCell {
  readonly row: number;
  readonly column: number;
}

/** @hime5 effect-three.geometry.surface.corners */
type CellCorners = readonly [number, number, number, number];

export const gridVertices = (
  { rows, columns }: SurfaceGrid,
  vertexAt: (row: number, column: number) => SurfaceVertex,
): readonly SurfaceVertex[] => {
  const vertices: SurfaceVertex[] = [];
  for (let row = 0; row <= rows; row += STEP) {
    for (let column = 0; column <= columns; column += STEP) {
      vertices.push(vertexAt(row, column));
    }
  }
  return vertices;
};

export const gridIndices = (
  { rows, columns }: SurfaceGrid,
  trianglesOf: (corners: CellCorners, cell: SurfaceCell) => readonly number[],
): readonly number[] => {
  const indices: number[] = [];
  const stride = columns + STEP;
  for (let row = 0; row < rows; row += STEP) {
    for (let column = 0; column < columns; column += STEP) {
      const near = row * stride + column;
      const far = near + stride;
      indices.push(...trianglesOf([near, far, far + STEP, near + STEP], { row, column }));
    }
  }
  return indices;
};

export const splitQuad = ([first, second, third, fourth]: CellCorners): readonly number[] => [
  first,
  second,
  fourth,
  second,
  third,
  fourth,
];

export const shiftIndices = (indices: readonly number[], offset: number): readonly number[] =>
  EffArray.map((index: number) => index + offset)(indices);

const pointAttribute = (points: readonly Vec3[]): ReturnType<typeof bufferAttribute> => {
  const values: number[] = [];
  for (const point of points) {
    values.push(point.x, point.y, point.zz);
  }
  return bufferAttribute(new Float32Array(values), VEC3_SIZE);
};

const uvAttribute = (points: readonly Vec2[]): ReturnType<typeof bufferAttribute> => {
  const values: number[] = [];
  for (const point of points) {
    values.push(point.x, point.y);
  }
  return bufferAttribute(new Float32Array(values), VEC2_SIZE);
};

export const linesGeometry = (points: readonly Vec3[]): BufferGeometry =>
  withBounds(bufferGeometry({ position: pointAttribute(points) }));

export const patchGeometry = (
  { vertices, indices }: SurfacePatch,
  groups: readonly GeometryGroup[] = [],
): BufferGeometry => {
  const positions = EffArray.map(({ position }: SurfaceVertex) => position)(vertices);
  const normals = EffArray.map(({ normal }: SurfaceVertex) => normal)(vertices);
  const uvs = EffArray.map(({ uv }: SurfaceVertex) => uv)(vertices);
  const index = bufferAttribute(new Uint32Array(indices), WHOLE);
  return withBounds(
    bufferGeometry(
      {
        position: pointAttribute(positions),
        normal: pointAttribute(normals),
        uv: uvAttribute(uvs),
      },
      { index: Option.some(index), groups },
    ),
  );
};
