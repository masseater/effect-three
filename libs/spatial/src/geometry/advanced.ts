import { ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { isClockWise, triangulateContour } from "@effect-three/math/curves";
import {
  vec2,
  vec3,
  vec3Cross,
  vec3Dot,
  vec3Length,
  vec3Normalize,
  vec3Sub,
} from "@effect-three/math/math";
import { Array as EffArray, Option, Predicate, Record as EffRecord } from "effect";

import type { BufferGeometry, NumericTypedArray, Vec2, Vec3 } from "#/types.ts";

import { computeVertexNormals } from "./attributes.ts";
import {
  bufferAttribute,
  bufferGeometry,
  buildIndexedGeometry,
  forEachTriangle,
  readVec3,
  withBounds,
} from "./mesh-helpers.ts";

/** @hime5 effect-three.geometry.advanced.edge-key-scale */
const EDGE_COS_EPS = 1e-6;

/** @hime5 effect-three.geometry.advanced.deg-half-turn */
const DEG_HALF_TURN = 180;

/** @hime5 effect-three.geometry.advanced.key-precision */
const KEY_PREC = 1e4;

/** @hime5 effect-three.geometry.advanced.max-tess */
const MAX_TESS_DEPTH = 4;

/** @hime5 effect-three.geometry.advanced.edge-entry */
interface EdgeEntry {
  readonly start: Vec3;
  readonly end: Vec3;
  readonly normals: readonly Vec3[];
}

const buildShapeVerts = (
  contour: readonly Vec2[],
): Readonly<{
  positions: readonly number[];
  normals: readonly number[];
  uvs: readonly number[];
}> => {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (const pt of contour) {
    positions.push(pt.x, pt.y, ZERO);
    normals.push(ZERO, ZERO, ONE);
    uvs.push(pt.x, pt.y);
  }
  return { positions, normals, uvs };
};

export const shapeGeometry = (contour: readonly Vec2[]): BufferGeometry => {
  const verts = buildShapeVerts(contour);
  const indices: number[] = [];
  for (const [i0, i1, i2] of triangulateContour(contour)) {
    indices.push(i0, i1, i2);
  }
  return buildIndexedGeometry({ ...verts, indices });
};

const extrudeContour = (rawContour: readonly Vec2[]): readonly Vec2[] => {
  if (isClockWise(rawContour)) {
    return EffArray.reverse(rawContour);
  }
  return rawContour;
};

const extrudeCapIndices = (contour: readonly Vec2[]): readonly number[] => {
  const indices: number[] = [];
  const count = contour.length;
  for (const [i0, i1, i2] of triangulateContour(contour)) {
    indices.push(i0, i2, i1, count + i0, count + i1, count + i2);
  }
  return indices;
};

const buildExtrudeCaps = (
  contour: readonly Vec2[],
  depth: number,
): Readonly<{
  positions: readonly number[];
  uvs: readonly number[];
  indices: readonly number[];
}> => {
  const positions: number[] = [];
  const uvs: number[] = [];
  for (const zz of [ZERO, depth]) {
    for (const pt of contour) {
      positions.push(pt.x, pt.y, zz);
      uvs.push(pt.x, pt.y);
    }
  }
  return { positions, uvs, indices: extrudeCapIndices(contour) };
};

const extrudeSideQuad = (p0: Vec2, p1: Vec2, depth: number): readonly number[] => [
  p0.x,
  p0.y,
  ZERO,
  p1.x,
  p1.y,
  ZERO,
  p1.x,
  p1.y,
  depth,
  p0.x,
  p0.y,
  depth,
];

const buildExtrudeSides = (
  contour: readonly Vec2[],
  depth: number,
  baseVertex: number,
): Readonly<{
  positions: readonly number[];
  uvs: readonly number[];
  indices: readonly number[];
}> => {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const count = contour.length;
  for (let step = ZERO; step < count; step += ONE) {
    const base = baseVertex + step * (TWO + TWO);
    positions.push(
      ...extrudeSideQuad(contour[step] ?? vec2(), contour[(step + ONE) % count] ?? vec2(), depth),
    );
    uvs.push(ZERO, ZERO, ONE, ZERO, ONE, ONE, ZERO, ONE);
    indices.push(base, base + ONE, base + TWO, base, base + TWO, base + THREE);
  }
  return { positions, uvs, indices };
};

export const extrudeGeometry = (rawContour: readonly Vec2[], depth = ONE): BufferGeometry => {
  const contour = extrudeContour(rawContour);
  const caps = buildExtrudeCaps(contour, depth);
  const sides = buildExtrudeSides(contour, depth, Math.floor(caps.positions.length / THREE));
  const indexed = buildIndexedGeometry({
    positions: [...caps.positions, ...sides.positions],
    uvs: [...caps.uvs, ...sides.uvs],
    indices: [...caps.indices, ...sides.indices],
  });
  return withBounds(computeVertexNormals(indexed));
};

const pointKey = (pt: Vec3): string =>
  `${Math.round(pt.x * KEY_PREC)},${Math.round(pt.y * KEY_PREC)},${Math.round(pt.zz * KEY_PREC)}`;

const edgeKey = (first: Vec3, second: Vec3): string => {
  const aKey = pointKey(first);
  const bKey = pointKey(second);
  if (aKey < bKey) {
    return `${aKey}|${bKey}`;
  }
  return `${bKey}|${aKey}`;
};

const triangleEdgeRecords = (
  pos: NumericTypedArray,
  tri: readonly [number, number, number],
): readonly Readonly<{ key: string; start: Vec3; end: Vec3; normal: Vec3 }>[] => {
  const p0 = readVec3(pos, tri[ZERO]);
  const p1 = readVec3(pos, tri[ONE]);
  const p2 = readVec3(pos, tri[TWO]);
  const cross = vec3Cross(vec3Sub(p1, p0), vec3Sub(p2, p0));
  if (vec3Length(cross) <= EDGE_COS_EPS) {
    return [];
  }
  const normal = vec3Normalize(cross);
  return [
    { key: edgeKey(p0, p1), start: p0, end: p1, normal },
    { key: edgeKey(p1, p2), start: p1, end: p2, normal },
    { key: edgeKey(p2, p0), start: p2, end: p0, normal },
  ];
};

const collectUniqueEdges = (
  geometry: BufferGeometry,
  pos: NumericTypedArray,
): ReadonlyMap<string, EdgeEntry> => {
  const edgeMap = new Map<string, EdgeEntry>();
  forEachTriangle(geometry, (tri) => {
    for (const rec of triangleEdgeRecords(pos, tri)) {
      const prev = edgeMap.get(rec.key);
      if (Predicate.isUndefined(prev)) {
        edgeMap.set(rec.key, { start: rec.start, end: rec.end, normals: [rec.normal] });
      } else {
        edgeMap.set(rec.key, {
          start: prev.start,
          end: prev.end,
          normals: [...prev.normals, rec.normal],
        });
      }
    }
  });
  return edgeMap;
};

const isCreaseEdge = (edge: EdgeEntry, cosThreshold: number): boolean => {
  const n0 = EffArray.get(edge.normals, ZERO);
  const n1 = EffArray.get(edge.normals, ONE);
  if (edge.normals.length !== TWO || Option.isNone(n0) || Option.isNone(n1)) {
    return true;
  }
  return vec3Dot(n0.value, n1.value) <= cosThreshold - EDGE_COS_EPS;
};

const emitThresholdEdgeLines = (
  edgeMap: ReadonlyMap<string, EdgeEntry>,
  cosThreshold: number,
): readonly number[] => {
  const lines: number[] = [];
  for (const edge of edgeMap.values()) {
    if (isCreaseEdge(edge, cosThreshold)) {
      lines.push(edge.start.x, edge.start.y, edge.start.zz, edge.end.x, edge.end.y, edge.end.zz);
    }
  }
  return lines;
};

export const edgesGeometry = (
  geometry: BufferGeometry,
  thresholdAngleDegrees = ONE,
): BufferGeometry => {
  const pos = EffRecord.get(geometry.attributes, "position");
  if (Option.isNone(pos)) {
    return bufferGeometry({});
  }
  const cosThreshold = Math.cos((thresholdAngleDegrees * Math.PI) / DEG_HALF_TURN);
  const lines = emitThresholdEdgeLines(collectUniqueEdges(geometry, pos.value.array), cosThreshold);
  const posAttr = bufferAttribute(new Float32Array(lines), THREE);
  return withBounds(bufferGeometry({ position: posAttr }));
};

const triWirePoints = (
  pos: NumericTypedArray,
  tri: readonly [number, number, number],
): readonly number[] => {
  const p0 = readVec3(pos, tri[ZERO]);
  const p1 = readVec3(pos, tri[ONE]);
  const p2 = readVec3(pos, tri[TWO]);
  return [
    p0.x,
    p0.y,
    p0.zz,
    p1.x,
    p1.y,
    p1.zz,
    p1.x,
    p1.y,
    p1.zz,
    p2.x,
    p2.y,
    p2.zz,
    p2.x,
    p2.y,
    p2.zz,
    p0.x,
    p0.y,
    p0.zz,
  ];
};

export const wireframeGeometry = (geometry: BufferGeometry): BufferGeometry => {
  const pos = EffRecord.get(geometry.attributes, "position");
  if (Option.isNone(pos)) {
    return bufferGeometry({});
  }
  const lines: number[] = [];
  forEachTriangle(geometry, (tri) => {
    lines.push(...triWirePoints(pos.value.array, tri));
  });
  const posAttr = bufferAttribute(new Float32Array(lines), THREE);
  return withBounds(bufferGeometry({ position: posAttr }));
};

const midpoint = (first: Vec3, second: Vec3): Vec3 => {
  const half = ONE / TWO;
  return vec3(
    (first.x + second.x) * half,
    (first.y + second.y) * half,
    (first.zz + second.zz) * half,
  );
};

const bisectLongestEdge = (
  tri: readonly [Vec3, Vec3, Vec3],
  lengths: readonly [number, number, number],
): readonly [readonly [Vec3, Vec3, Vec3], readonly [Vec3, Vec3, Vec3]] => {
  const [p0, p1, p2] = tri;
  const [d01, d12, d20] = lengths;
  if (d01 >= d12 && d01 >= d20) {
    const mid = midpoint(p0, p1);
    return [
      [p0, mid, p2],
      [mid, p1, p2],
    ];
  }
  if (d12 >= d20) {
    const mid = midpoint(p1, p2);
    return [
      [p0, p1, mid],
      [p0, mid, p2],
    ];
  }
  const mid = midpoint(p2, p0);
  return [
    [p0, p1, mid],
    [mid, p1, p2],
  ];
};

const splitTriangle = (
  tri: readonly [Vec3, Vec3, Vec3],
  state: Readonly<{ depth: number; maxEdgeSq: number }>,
): readonly number[] => {
  const [p0, p1, p2] = tri;
  const lengths: readonly [number, number, number] = [
    vec3Length(vec3Sub(p1, p0)),
    vec3Length(vec3Sub(p2, p1)),
    vec3Length(vec3Sub(p0, p2)),
  ];
  const longest = Math.max(lengths[ZERO], lengths[ONE], lengths[TWO]);
  if (state.depth <= ZERO || longest * longest <= state.maxEdgeSq) {
    return [p0.x, p0.y, p0.zz, p1.x, p1.y, p1.zz, p2.x, p2.y, p2.zz];
  }
  const [left, right] = bisectLongestEdge(tri, lengths);
  const next = { depth: state.depth - ONE, maxEdgeSq: state.maxEdgeSq };
  return [...splitTriangle(left, next), ...splitTriangle(right, next)];
};

export const tessellateGeometry = (
  geometry: BufferGeometry,
  maxEdgeLength = ONE,
): BufferGeometry => {
  const pos = EffRecord.get(geometry.attributes, "position");
  if (Option.isNone(pos)) {
    return geometry;
  }
  const maxEdgeSq = maxEdgeLength * maxEdgeLength;
  const out: number[] = [];
  forEachTriangle(geometry, ([i0, i1, i2]) => {
    const tri: readonly [Vec3, Vec3, Vec3] = [
      readVec3(pos.value.array, i0),
      readVec3(pos.value.array, i1),
      readVec3(pos.value.array, i2),
    ];
    out.push(...splitTriangle(tri, { depth: MAX_TESS_DEPTH, maxEdgeSq }));
  });
  const base = bufferGeometry({ position: bufferAttribute(new Float32Array(out), THREE) });
  return withBounds(computeVertexNormals(base));
};
