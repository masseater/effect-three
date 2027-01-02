import { ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { vec3, vec3Length, vec3Sub } from "@effect-three/math/math";
import { Option, Record as EffRecord } from "effect";

import type { BufferGeometry, Vec3 } from "#/types.ts";

import { computeVertexNormals } from "./attributes.ts";
import {
  bufferAttribute,
  bufferGeometry,
  forEachTriangle,
  readVec3,
  withBounds,
} from "./mesh-helpers.ts";

/** @hime5 effect-three.geometry.tessellate.max-depth */
const MAX_TESS_DEPTH = 4;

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
