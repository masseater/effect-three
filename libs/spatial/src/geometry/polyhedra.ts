import {
  EIGHT,
  ELEVEN,
  FIVE,
  FOUR,
  HALF,
  NEG_ONE,
  NINE,
  ONE,
  SEVEN,
  SIX,
  TEN,
  THREE,
  TWO,
  TWO_PI,
  ZERO,
} from "@effect-three/core/numbers";
import { vec3, vec3Normalize } from "@effect-three/math/math";

import type { BufferGeometry, Vec3 } from "#/types.ts";

import { computeVertexNormals } from "./attributes.ts";
import { bufferAttribute, bufferGeometry, withBounds } from "./mesh-helpers.ts";

/** @hime5 effect-three.geometry.polyhedra.golden */
const PHI = (ONE + Math.sqrt(THREE + TWO)) * HALF;

const lerpPoint = (first: Vec3, second: Vec3, param: number): Vec3 =>
  vec3(
    first.x + (second.x - first.x) * param,
    first.y + (second.y - first.y) * param,
    first.zz + (second.zz - first.zz) * param,
  );

const buildSubdivisionRow = (
  start: Vec3,
  end: Vec3,
  counts: Readonly<{ row: number; cols: number }>,
): readonly Vec3[] => {
  const rowCols = counts.cols - counts.row;
  const items: Vec3[] = [];
  for (let col = ZERO; col <= rowCols; col += ONE) {
    if (col === ZERO && counts.row === counts.cols) {
      items.push(start);
    } else {
      items.push(lerpPoint(start, end, col / rowCols));
    }
  }
  return items;
};

const buildSubdivisionGrid = (
  tri: readonly [Vec3, Vec3, Vec3],
  cols: number,
): readonly (readonly Vec3[])[] => {
  const [first, second, third] = tri;
  const grid: (readonly Vec3[])[] = [];
  for (let row = ZERO; row <= cols; row += ONE) {
    const start = lerpPoint(first, third, row / cols);
    const end = lerpPoint(second, third, row / cols);
    grid.push(buildSubdivisionRow(start, end, { row, cols }));
  }
  return grid;
};

const pushTriPoints = (
  out: readonly number[],
  pts: readonly [Vec3, Vec3, Vec3],
): readonly number[] => {
  const [p0, p1, p2] = pts;
  return [...out, p0.x, p0.y, p0.zz, p1.x, p1.y, p1.zz, p2.x, p2.y, p2.zz];
};

const subdivisionCellPts = (
  cur: readonly Vec3[],
  nxt: readonly Vec3[],
  state: Readonly<{ col: number; fallback: Vec3 }>,
): readonly [Vec3, Vec3, Vec3] => {
  const kIdx = Math.floor(state.col / TWO);
  if (state.col % TWO === ZERO) {
    return [
      cur[kIdx] ?? state.fallback,
      cur[kIdx + ONE] ?? state.fallback,
      nxt[kIdx] ?? state.fallback,
    ];
  }
  return [
    cur[kIdx + ONE] ?? state.fallback,
    nxt[kIdx + ONE] ?? state.fallback,
    nxt[kIdx] ?? state.fallback,
  ];
};

const emitSubdivisionTriangles = (
  grid: readonly (readonly Vec3[])[],
  fallback: Vec3,
): readonly number[] => {
  const cols = grid.length - ONE;
  let out: readonly number[] = [];
  for (let row = ZERO; row < cols; row += ONE) {
    const cur = grid[row] ?? [];
    const nxt = grid[row + ONE] ?? [];
    const count = TWO * (cols - row) - ONE;
    for (let col = ZERO; col < count; col += ONE) {
      out = pushTriPoints(out, subdivisionCellPts(cur, nxt, { col, fallback }));
    }
  }
  return out;
};

const wrapLowU = (coord: number): number => {
  if (coord < HALF) {
    return coord + ONE;
  }
  return coord;
};

const fixUvTriangleSeam = (uvs: Float32Array, tri: number): void => {
  const i0 = tri * THREE * TWO;
  const i1 = (tri * THREE + ONE) * TWO;
  const i2 = (tri * THREE + TWO) * TWO;
  const u0 = uvs[i0] ?? ZERO;
  const u1 = uvs[i1] ?? ZERO;
  const u2 = uvs[i2] ?? ZERO;
  if (Math.max(u0, u1, u2) - Math.min(u0, u1, u2) > HALF) {
    uvs[i0] = wrapLowU(u0);
    uvs[i1] = wrapLowU(u1);
    uvs[i2] = wrapLowU(u2);
  }
};

const fixUvSeam = (uvs: Float32Array, triCount: number): void => {
  for (let tri = ZERO; tri < triCount; tri += ONE) {
    fixUvTriangleSeam(uvs, tri);
  }
};

const readPolyVertex = (vertices: readonly number[], idx: number): Vec3 => {
  const base = idx * THREE;
  return vec3(vertices[base] ?? ZERO, vertices[base + ONE] ?? ZERO, vertices[base + TWO] ?? ZERO);
};

const writeProjectedPolyVert = (
  source: Readonly<{ rawPositions: readonly number[]; vert: number }>,
  radius: number,
  out: Readonly<{ positions: Float32Array; uvs: Float32Array }>,
): void => {
  const { rawPositions, vert } = source;
  const off = vert * THREE;
  const unit = vec3Normalize(readPolyVertex(rawPositions, vert));
  out.positions[off] = unit.x * radius;
  out.positions[off + ONE] = unit.y * radius;
  out.positions[off + TWO] = unit.zz * radius;
  out.uvs[vert * TWO] = Math.atan2(unit.x, -unit.zz) / TWO_PI + HALF;
  const horiz = Math.hypot(unit.x, unit.zz);
  out.uvs[vert * TWO + ONE] = ONE - (Math.atan2(-unit.y, horiz) / Math.PI + HALF);
};

const projectPolyVerts = (
  rawPositions: readonly number[],
  radius: number,
): Readonly<{ positions: Float32Array; uvs: Float32Array }> => {
  const vertCount = Math.floor(rawPositions.length / THREE);
  const out = {
    positions: new Float32Array(rawPositions.length),
    uvs: new Float32Array(vertCount * TWO),
  };
  for (let vert = ZERO; vert < vertCount; vert += ONE) {
    writeProjectedPolyVert({ rawPositions, vert }, radius, out);
  }
  fixUvSeam(out.uvs, Math.floor(vertCount / THREE));
  return out;
};

const subdividePolyFaces = (
  vertices: readonly number[],
  indices: readonly number[],
  cols: number,
): number[] => {
  const rawPositions: number[] = [];
  for (let step = ZERO; step < indices.length; step += THREE) {
    const first = readPolyVertex(vertices, indices[step] ?? ZERO);
    const second = readPolyVertex(vertices, indices[step + ONE] ?? ZERO);
    const third = readPolyVertex(vertices, indices[step + TWO] ?? ZERO);
    rawPositions.push(
      ...emitSubdivisionTriangles(buildSubdivisionGrid([first, second, third], cols), first),
    );
  }
  return rawPositions;
};

export const polyhedronGeometry = (
  vertices: readonly number[],
  indices: readonly number[],
  options: Readonly<{ radius?: number; detail?: number }> = {},
): BufferGeometry => {
  const cols = Math.max(ZERO, Math.floor(options.detail ?? ZERO)) + ONE;
  const rawPositions = subdividePolyFaces(vertices, indices, cols);
  const { positions, uvs } = projectPolyVerts(rawPositions, options.radius ?? ONE);
  const base = bufferGeometry({
    position: bufferAttribute(positions, THREE),
    uv: bufferAttribute(uvs, TWO),
  });
  return withBounds(computeVertexNormals(base));
};

export const tetrahedronGeometry = (radius = ONE, detail = ZERO): BufferGeometry =>
  polyhedronGeometry(
    [ONE, ONE, ONE, NEG_ONE, NEG_ONE, ONE, NEG_ONE, ONE, NEG_ONE, ONE, NEG_ONE, NEG_ONE],
    [TWO, ONE, ZERO, ZERO, THREE, TWO, ONE, THREE, ZERO, TWO, THREE, ONE],
    { radius, detail },
  );

export const octahedronGeometry = (radius = ONE, detail = ZERO): BufferGeometry =>
  polyhedronGeometry(
    [
      ONE,
      ZERO,
      ZERO,
      NEG_ONE,
      ZERO,
      ZERO,
      ZERO,
      ONE,
      ZERO,
      ZERO,
      NEG_ONE,
      ZERO,
      ZERO,
      ZERO,
      ONE,
      ZERO,
      ZERO,
      NEG_ONE,
    ],
    [
      ZERO,
      TWO,
      FOUR,
      ZERO,
      FOUR,
      THREE,
      ZERO,
      THREE,
      FIVE,
      ZERO,
      FIVE,
      TWO,
      ONE,
      FOUR,
      TWO,
      ONE,
      THREE,
      FOUR,
      ONE,
      FIVE,
      THREE,
      ONE,
      TWO,
      FIVE,
    ],
    { radius, detail },
  );

/** @hime5 effect-three.geometry.polyhedra.icosahedron-verts */
const ICOSAHEDRON_VERTS: readonly number[] = [
  NEG_ONE,
  PHI,
  ZERO,
  ONE,
  PHI,
  ZERO,
  NEG_ONE,
  -PHI,
  ZERO,
  ONE,
  -PHI,
  ZERO,
  ZERO,
  NEG_ONE,
  PHI,
  ZERO,
  ONE,
  PHI,
  ZERO,
  NEG_ONE,
  -PHI,
  ZERO,
  ONE,
  -PHI,
  PHI,
  ZERO,
  NEG_ONE,
  PHI,
  ZERO,
  ONE,
  -PHI,
  ZERO,
  NEG_ONE,
  -PHI,
  ZERO,
  ONE,
];

/** @hime5 effect-three.geometry.polyhedra.icosahedron-faces */
const ICOSAHEDRON_FACES: readonly number[] = [
  ZERO,
  ELEVEN,
  FIVE,
  ZERO,
  FIVE,
  ONE,
  ZERO,
  ONE,
  SEVEN,
  ZERO,
  SEVEN,
  TEN,
  ZERO,
  TEN,
  ELEVEN,
  ONE,
  FIVE,
  NINE,
  FIVE,
  ELEVEN,
  FOUR,
  ELEVEN,
  TEN,
  TWO,
  TEN,
  SEVEN,
  SIX,
  SEVEN,
  ONE,
  EIGHT,
  THREE,
  NINE,
  FOUR,
  THREE,
  FOUR,
  TWO,
  THREE,
  TWO,
  SIX,
  THREE,
  SIX,
  EIGHT,
  THREE,
  EIGHT,
  NINE,
  FOUR,
  NINE,
  FIVE,
  TWO,
  FOUR,
  ELEVEN,
  SIX,
  TWO,
  TEN,
  EIGHT,
  SIX,
  SEVEN,
  NINE,
  EIGHT,
  ONE,
];

export const icosahedronGeometry = (radius = ONE, detail = ZERO): BufferGeometry =>
  polyhedronGeometry(ICOSAHEDRON_VERTS, ICOSAHEDRON_FACES, { radius, detail });
