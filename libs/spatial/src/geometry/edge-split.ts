import { vec3, vec3Cross, vec3Dot, vec3Normalize, vec3Sub } from "@effect-three/math/math";
import {
  NOTHING,
  STEP,
  VEC3_SIZE,
  WHOLE,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate, Record as EffRecord } from "effect";

import type { BufferAttribute, BufferGeometry, NumericTypedArray, Vec3 } from "#/types.ts";

import {
  bufferAttribute,
  bufferGeometry,
  forEachTriangle,
  readVec3,
  withBounds,
} from "./mesh-helpers.ts";

/** @hime5 effect-three.geometry.edge-split.cos-eps */
const EDGE_COS_EPS = 1e-6;

/** @hime5 effect-three.geometry.edge-split.adjacency */
interface Adjacency {
  readonly faceNormals: readonly Vec3[];
  readonly vertTris: ReadonlyMap<number, readonly number[]>;
  readonly triVerts: readonly (readonly [number, number, number])[];
}

const computeAdjacency = (geometry: BufferGeometry, pos: NumericTypedArray): Adjacency => {
  const faceNormals: Vec3[] = [];
  const vertTris = new Map<number, readonly number[]>();
  const triVerts: (readonly [number, number, number])[] = [];
  forEachTriangle(geometry, (tri, triIdx) => {
    const p0 = readVec3(pos, tri[X_OFFSET]);
    const e1 = vec3Sub(readVec3(pos, tri[Y_OFFSET]), p0);
    const e2 = vec3Sub(readVec3(pos, tri[Z_OFFSET]), p0);
    faceNormals.push(vec3Normalize(vec3Cross(e1, e2)));
    triVerts.push(tri);
    for (const vert of tri) {
      const prev = vertTris.get(vert) ?? [];
      vertTris.set(vert, [...prev, triIdx]);
    }
  });
  return { faceNormals, vertTris, triVerts };
};

const smoothGroupForCorner = (
  ownNorm: Vec3,
  candidates: readonly number[],
  spec: Readonly<{ faceNormals: readonly Vec3[]; cosCut: number }>,
): Readonly<{ group: readonly number[]; sum: Vec3 }> => {
  let sum = vec3();
  const group: number[] = [];
  for (const other of candidates) {
    const otherNorm = spec.faceNormals[other] ?? ownNorm;
    if (vec3Dot(ownNorm, otherNorm) >= spec.cosCut - EDGE_COS_EPS) {
      sum = vec3(sum.x + otherNorm.x, sum.y + otherNorm.y, sum.zz + otherNorm.zz);
      group.push(other);
    }
  }
  return { group, sum };
};

const readVertComponents = (attr: BufferAttribute, srcVert: number): readonly number[] => {
  const out: number[] = [];
  for (let comp = 0; comp < attr.itemSize; comp += STEP) {
    out.push(attr.array[srcVert * attr.itemSize + comp] ?? NOTHING);
  }
  return out;
};

const buildSplitAttributes = (
  geometry: BufferGeometry,
  attrNames: readonly string[],
  split: Readonly<{ outNormals: readonly number[]; srcVerts: readonly number[] }>,
): Readonly<Record<string, BufferAttribute>> => {
  const nextAttrs: Record<string, BufferAttribute> = {
    normal: bufferAttribute(new Float32Array(split.outNormals), VEC3_SIZE),
  };
  for (const name of attrNames) {
    const orig = EffRecord.get(geometry.attributes, name);
    if (Option.isSome(orig)) {
      const data: number[] = [];
      for (const srcVert of split.srcVerts) {
        data.push(...readVertComponents(orig.value, srcVert));
      }
      nextAttrs[name] = bufferAttribute(new Float32Array(data), orig.value.itemSize, {
        normalized: orig.value.normalized,
      });
    }
  }
  return nextAttrs;
};

const formatCornerKey = (srcVert: number, group: readonly number[]): string => {
  const parts: string[] = [];
  for (const id of group) {
    parts.push(String(id));
  }
  return `${srcVert}:${EffArray.join(parts, ",")}`;
};

/** @hime5 effect-three.geometry.edge-split.corner-info */
interface CornerInfo {
  readonly key: string;
  readonly smoothNorm: Vec3;
  readonly srcVert: number;
}

const splitCornerInfo = (
  adjacency: Adjacency,
  cursor: Readonly<{ triIdx: number; srcVert: number }>,
  cosCut: number,
): CornerInfo => {
  const ownNorm = adjacency.faceNormals[cursor.triIdx] ?? vec3(NOTHING, WHOLE, NOTHING);
  const candidates = adjacency.vertTris.get(cursor.srcVert) ?? [cursor.triIdx];
  const { group, sum } = smoothGroupForCorner(ownNorm, candidates, {
    faceNormals: adjacency.faceNormals,
    cosCut,
  });
  return {
    key: formatCornerKey(cursor.srcVert, group),
    smoothNorm: vec3Normalize(sum),
    srcVert: cursor.srcVert,
  };
};

const collectSplitCorners = (adjacency: Adjacency, cosCut: number): readonly CornerInfo[] => {
  const corners: CornerInfo[] = [];
  for (let triIdx = 0; triIdx < adjacency.triVerts.length; triIdx += STEP) {
    const verts = adjacency.triVerts[triIdx];
    if (Predicate.isNotUndefined(verts)) {
      for (const srcVert of verts) {
        corners.push(splitCornerInfo(adjacency, { triIdx, srcVert }, cosCut));
      }
    }
  }
  return corners;
};

const buildCornerMap = (
  corners: readonly CornerInfo[],
): Readonly<{ unique: readonly CornerInfo[]; indexMap: ReadonlyMap<string, number> }> => {
  const indexMap = new Map<string, number>();
  const unique: CornerInfo[] = [];
  for (const corner of corners) {
    if (!indexMap.has(corner.key)) {
      indexMap.set(corner.key, unique.length);
      unique.push(corner);
    }
  }
  return { unique, indexMap };
};

const uniqueSplitCorners = (
  corners: readonly CornerInfo[],
): Readonly<{ unique: readonly CornerInfo[]; outIndices: readonly number[] }> => {
  const { unique, indexMap } = buildCornerMap(corners);
  const outIndices: number[] = [];
  for (const corner of corners) {
    outIndices.push(indexMap.get(corner.key) ?? NOTHING);
  }
  return { unique, outIndices };
};

const buildSplitTopology = (
  adjacency: Adjacency,
  cosCut: number,
): Readonly<{
  outNormals: readonly number[];
  srcVerts: readonly number[];
  outIndices: readonly number[];
}> => {
  const { unique, outIndices } = uniqueSplitCorners(collectSplitCorners(adjacency, cosCut));
  const outNormals: number[] = [];
  const srcVerts: number[] = [];
  for (const corner of unique) {
    outNormals.push(corner.smoothNorm.x, corner.smoothNorm.y, corner.smoothNorm.zz);
    srcVerts.push(corner.srcVert);
  }
  return { outNormals, srcVerts, outIndices };
};

export const edgeSplitGeometry = (
  geometry: BufferGeometry,
  cutOffAngle: number,
): BufferGeometry => {
  const pos = EffRecord.get(geometry.attributes, "position");
  if (Option.isNone(pos)) {
    return geometry;
  }
  const adjacency = computeAdjacency(geometry, pos.value.array);
  const { outNormals, srcVerts, outIndices } = buildSplitTopology(adjacency, Math.cos(cutOffAngle));
  const attrNames = EffArray.filter(
    EffRecord.keys(geometry.attributes),
    (name) => name !== "normal",
  );
  const nextAttrs = buildSplitAttributes(geometry, attrNames, { outNormals, srcVerts });
  const indexAttr = bufferAttribute(new Uint32Array(outIndices), WHOLE);
  return withBounds(bufferGeometry(nextAttrs, { index: Option.some(indexAttr) }));
};
