import {
  box3Empty,
  box3ExpandByPoint,
  mat3NormalMatrix,
  mat4Determinant,
  mat4Invert,
  mat4Multiply,
  vec3,
  vec3ApplyMat3,
  vec3ApplyMat4,
  vec3Dot,
  vec3Length,
  vec3Normalize,
  vec3Scale,
  vec3Sub,
} from "@effect-three/math/math";
import {
  LAST_OFFSET,
  NOTHING,
  STEP,
  TWICE,
  VEC3_SIZE,
  VEC4_SIZE,
  WHOLE,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Array as EffArray, Number as EffNumber, Option, Order, Predicate, Stream } from "effect";

import type { RayDescriptor, RaycastHit, Vec3 } from "#/types.ts";

import type { Box3, BufferGeometry, Mat4 } from "./contract.ts";
import { rayAt, rayDistanceToPoint, rayIntersectBox3, rayIntersectTriangle } from "./ray.ts";
import type { TriangleVerts } from "./ray.ts";

const byDistance: Order.Order<RaycastHit> = Order.mapInput(Order.Number, (hit) => hit.distance);

const sortHits = (hits: readonly RaycastHit[]): readonly RaycastHit[] =>
  EffArray.sort(hits, byDistance);

const readVert = (arr: Float32Array, index: number): Vec3 => {
  const base = index * VEC3_SIZE;
  return vec3(
    arr[base] ?? NOTHING,
    arr[base + Y_OFFSET] ?? NOTHING,
    arr[base + Z_OFFSET] ?? NOTHING,
  );
};

const readTriangle = (
  geometry: BufferGeometry,
  faceIndex: number,
): Option.Option<TriangleVerts> => {
  const pos = geometry.attributes["position"];
  if (Predicate.isUndefined(pos) || !(pos.array instanceof Float32Array)) {
    return Option.none();
  }
  const base = faceIndex * VEC3_SIZE;
  if (Option.isSome(geometry.index)) {
    const idx = geometry.index.value.array;
    return Option.some([
      readVert(pos.array, idx[base] ?? NOTHING),
      readVert(pos.array, idx[base + Y_OFFSET] ?? NOTHING),
      readVert(pos.array, idx[base + Z_OFFSET] ?? NOTHING),
    ]);
  }
  return Option.some([
    readVert(pos.array, base),
    readVert(pos.array, base + STEP),
    readVert(pos.array, base + Z_OFFSET),
  ]);
};

export const countGeometryFaces = (geometry: BufferGeometry): number => {
  if (Option.isSome(geometry.index)) {
    return Math.floor(geometry.index.value.count / VEC3_SIZE);
  }
  const pos = geometry.attributes["position"];
  if (Predicate.isUndefined(pos)) {
    return NOTHING;
  }
  return Math.floor(pos.count / VEC3_SIZE);
};

export const raycastGeometry = (
  geometry: BufferGeometry,
  ray: RayDescriptor,
  backfaceCulling = false,
): readonly RaycastHit[] => {
  const faces = countGeometryFaces(geometry);
  const hits: RaycastHit[] = [];
  for (let face = 0; face < faces; face += STEP) {
    const tri = readTriangle(geometry, face);
    if (Option.isSome(tri)) {
      const hit = rayIntersectTriangle(ray, tri.value, backfaceCulling);
      if (Option.isSome(hit)) {
        hits.push({ ...hit.value, faceIndex: face, instanceId: 0 });
      }
    }
  }
  return sortHits(hits);
};

const transformHitToWorld = (
  hit: RaycastHit,
  ctx: Readonly<{ worldMat: Mat4; ray: RayDescriptor; instanceId: number }>,
): RaycastHit => {
  const worldPoint = vec3ApplyMat4(hit.point, ctx.worldMat);
  const dist = vec3Length(vec3Sub(worldPoint, ctx.ray.origin));
  const normalMat = mat3NormalMatrix(ctx.worldMat);
  return {
    distance: dist,
    point: worldPoint,
    normal: vec3Normalize(vec3ApplyMat3(hit.normal, normalMat)),
    faceIndex: hit.faceIndex,
    instanceId: ctx.instanceId,
  };
};

const toLocalRay = (ray: RayDescriptor, invMat: Mat4): RayDescriptor => {
  const localOrigin = vec3ApplyMat4(ray.origin, invMat);
  const localEnd = vec3ApplyMat4(rayAt(ray, WHOLE), invMat);
  return { origin: localOrigin, direction: vec3Normalize(vec3Sub(localEnd, localOrigin)) };
};

export const raycastMesh = (
  geometry: BufferGeometry,
  worldMatrix: Mat4,
  options: Readonly<{ ray: RayDescriptor; backfaceCulling?: boolean }>,
): readonly RaycastHit[] => {
  if (mat4Determinant(worldMatrix) === NOTHING) {
    return [];
  }
  const localRay = toLocalRay(options.ray, mat4Invert(worldMatrix));
  const localHits = raycastGeometry(geometry, localRay, options.backfaceCulling ?? false);
  const out: RaycastHit[] = [];
  const ctx = { worldMat: worldMatrix, ray: options.ray, instanceId: 0 };
  for (const hit of localHits) {
    out.push(transformHitToWorld(hit, ctx));
  }
  return sortHits(out);
};

export const raycastInstancedMesh = (
  geometry: BufferGeometry,
  meshWorld: Mat4,
  spec: Readonly<{ instanceMatrices: readonly Mat4[]; ray: RayDescriptor }>,
): readonly RaycastHit[] => {
  const hits: RaycastHit[] = [];
  for (let inst = 0; inst < spec.instanceMatrices.length; inst += STEP) {
    const instMat = spec.instanceMatrices[inst];
    if (Predicate.isNotUndefined(instMat)) {
      const combined = mat4Multiply(meshWorld, instMat);
      for (const hit of raycastMesh(geometry, combined, { ray: spec.ray })) {
        hits.push({ ...hit, instanceId: inst });
      }
    }
  }
  return sortHits(hits);
};

export const raycastPoints = (
  positions: Float32Array,
  ray: RayDescriptor,
  threshold = WHOLE / VEC4_SIZE,
): readonly RaycastHit[] => {
  const count = Math.floor(positions.length / VEC3_SIZE);
  const hits: RaycastHit[] = [];
  for (let idx = 0; idx < count; idx += STEP) {
    const pt = readVert(positions, idx);
    if (rayDistanceToPoint(ray, pt) <= threshold) {
      hits.push({
        distance: vec3Length(vec3Sub(pt, ray.origin)),
        point: pt,
        normal: vec3(NOTHING, WHOLE, NOTHING),
        faceIndex: idx,
        instanceId: 0,
      });
    }
  }
  return sortHits(hits);
};

/** @hime5 effect-three.runtime.interaction.seg-params */
interface SegmentQueryParams {
  readonly a01: number;
  readonly b0: number;
  readonly b1: number;
  readonly cTerm: number;
  readonly segExtent: number;
  readonly det: number;
}

/** @hime5 effect-three.runtime.interaction.seg-solution */
interface SegmentSolution {
  readonly s0: number;
  readonly s1: number;
  readonly sqrDist: number;
}

const clampExtent = (val: number, extent: number): number =>
  EffNumber.clamp(val, { minimum: -extent, maximum: extent });

const endpointSqrDist = (params: SegmentQueryParams, s1: number): SegmentSolution => {
  const s0 = Math.max(NOTHING, -(params.a01 * s1 + params.b0));
  return { s0, s1, sqrDist: -s0 * s0 + s1 * (s1 + TWICE * params.b1) + params.cTerm };
};

const solveFrontInterior = (params: SegmentQueryParams, s1Raw: number): SegmentSolution => {
  const invDet = WHOLE / params.det;
  const s0 = (params.a01 * params.b1 - params.b0) * invDet;
  const s1 = s1Raw * invDet;
  const sqrDist =
    s0 * (s0 + params.a01 * s1 + TWICE * params.b0) +
    s1 * (params.a01 * s0 + s1 + TWICE * params.b1) +
    params.cTerm;
  return { s0, s1, sqrDist };
};

const solveRaySegFront = (params: SegmentQueryParams): SegmentSolution => {
  const extDet = params.segExtent * params.det;
  const s1Raw = params.a01 * params.b0 - params.b1;
  if (EffNumber.between(s1Raw, { minimum: -extDet, maximum: extDet })) {
    return solveFrontInterior(params, s1Raw);
  }
  if (s1Raw > extDet) {
    return endpointSqrDist(params, params.segExtent);
  }
  return endpointSqrDist(params, -params.segExtent);
};

const solveBehindEdge = (params: SegmentQueryParams, edge: number): SegmentSolution => {
  const s0 = Math.max(NOTHING, -(params.a01 * edge + params.b0));
  if (s0 > NOTHING) {
    return { s0, s1: edge, sqrDist: -s0 * s0 + edge * (edge + TWICE * params.b1) + params.cTerm };
  }
  const s1 = clampExtent(-params.b1, params.segExtent);
  return { s0, s1, sqrDist: s1 * (s1 + TWICE * params.b1) + params.cTerm };
};

const solveRaySegBehind = (params: SegmentQueryParams): SegmentSolution => {
  const extDet = params.segExtent * params.det;
  const s1Raw = params.a01 * params.b0 - params.b1;
  if (s1Raw > -extDet && s1Raw <= extDet) {
    const s1 = clampExtent(-params.b1, params.segExtent);
    return { s0: 0, s1, sqrDist: s1 * (s1 + TWICE * params.b1) + params.cTerm };
  }
  if (s1Raw <= -extDet) {
    return solveBehindEdge(params, -params.segExtent);
  }
  return solveBehindEdge(params, params.segExtent);
};

const solveRaySegParallel = (params: SegmentQueryParams): SegmentSolution => {
  if (params.a01 > NOTHING) {
    return endpointSqrDist(params, -params.segExtent);
  }
  return endpointSqrDist(params, params.segExtent);
};

const solveNonParallel = (params: SegmentQueryParams): SegmentSolution => {
  if (params.a01 * params.b1 - params.b0 >= NOTHING) {
    return solveRaySegFront(params);
  }
  return solveRaySegBehind(params);
};

const segmentMidPoint = (segA: Vec3, segB: Vec3): Vec3 =>
  vec3((segA.x + segB.x) / TWICE, (segA.y + segB.y) / TWICE, (segA.zz + segB.zz) / TWICE);

const buildSegParams = (
  ray: RayDescriptor,
  seg: Readonly<{ center: Vec3; dir: Vec3; len: number }>,
): SegmentQueryParams => {
  const diff = vec3Sub(ray.origin, seg.center);
  const a01 = -vec3Dot(ray.direction, seg.dir);
  return {
    a01,
    b0: vec3Dot(diff, ray.direction),
    b1: -vec3Dot(diff, seg.dir),
    cTerm: vec3Dot(diff, diff),
    segExtent: seg.len / TWICE,
    det: Math.abs(WHOLE - a01 * a01),
  };
};

const solvePointSegment = (
  ray: RayDescriptor,
  segA: Vec3,
): Readonly<{ sqrDist: number; pointOnRay: Vec3; pointOnSeg: Vec3 }> => {
  const dist = rayDistanceToPoint(ray, segA);
  const proj = vec3Dot(vec3Sub(segA, ray.origin), ray.direction);
  return {
    sqrDist: dist * dist,
    pointOnRay: rayAt(ray, Math.max(NOTHING, proj)),
    pointOnSeg: segA,
  };
};

const solveSegmentSolution = (params: SegmentQueryParams): SegmentSolution => {
  if (params.det > Number.EPSILON) {
    return solveNonParallel(params);
  }
  return solveRaySegParallel(params);
};

const distanceSqToSegment = (
  ray: RayDescriptor,
  segA: Vec3,
  segB: Vec3,
): Readonly<{ sqrDist: number; pointOnRay: Vec3; pointOnSeg: Vec3 }> => {
  const segVec = vec3Sub(segB, segA);
  const segLen = vec3Length(segVec);
  if (segLen <= Number.EPSILON) {
    return solvePointSegment(ray, segA);
  }
  const center = segmentMidPoint(segA, segB);
  const dir = vec3Scale(segVec, WHOLE / segLen);
  const solved = solveSegmentSolution(buildSegParams(ray, { center, dir, len: segLen }));
  return {
    sqrDist: Math.max(NOTHING, solved.sqrDist),
    pointOnRay: rayAt(ray, solved.s0),
    pointOnSeg: vec3Sub(center, vec3Scale(dir, -solved.s1)),
  };
};

export const raycastLine = (
  positions: Float32Array,
  ray: RayDescriptor,
  threshold = WHOLE / VEC4_SIZE,
): readonly RaycastHit[] => {
  const segCount = Math.floor(positions.length / (VEC3_SIZE * TWICE));
  const thresholdSq = threshold * threshold;
  const hits: RaycastHit[] = [];
  for (let seg = 0; seg < segCount; seg += STEP) {
    const hit = distanceSqToSegment(
      ray,
      readVert(positions, seg * TWICE),
      readVert(positions, seg * TWICE + WHOLE),
    );
    if (hit.sqrDist <= thresholdSq) {
      hits.push({
        distance: vec3Length(vec3Sub(hit.pointOnRay, ray.origin)),
        point: hit.pointOnSeg,
        normal: vec3(NOTHING, WHOLE, NOTHING),
        faceIndex: seg,
        instanceId: 0,
      });
    }
  }
  return sortHits(hits);
};

/** @hime5 effect-three.runtime.interaction.bvh-node */
export interface BvhNode {
  readonly box: Box3;
  readonly faces: readonly number[];
  readonly left: Option.Option<BvhNode>;
  readonly right: Option.Option<BvhNode>;
}

/** @hime5 effect-three.runtime.interaction.bvh-leaf-size */
const BVH_LEAF_LIMIT = 4;

const faceBounds = (tri: TriangleVerts): Box3 => {
  const box0 = box3ExpandByPoint(box3Empty(), tri[X_OFFSET]);
  const box1 = box3ExpandByPoint(box0, tri[Y_OFFSET]);
  return box3ExpandByPoint(box1, tri[Z_OFFSET]);
};

const mergeBox = (first: Box3, second: Box3): Box3 => ({
  min: vec3(
    Math.min(first.min.x, second.min.x),
    Math.min(first.min.y, second.min.y),
    Math.min(first.min.zz, second.min.zz),
  ),
  max: vec3(
    Math.max(first.max.x, second.max.x),
    Math.max(first.max.y, second.max.y),
    Math.max(first.max.zz, second.max.zz),
  ),
});

const computeFacesBox = (geometry: BufferGeometry, faces: readonly number[]): Box3 => {
  let box = box3Empty();
  for (const face of faces) {
    const tri = readTriangle(geometry, face);
    if (Option.isSome(tri)) {
      box = mergeBox(box, faceBounds(tri.value));
    }
  }
  return box;
};

const buildNode = (geometry: BufferGeometry, faces: readonly number[]): BvhNode => {
  const box = computeFacesBox(geometry, faces);
  if (faces.length <= BVH_LEAF_LIMIT) {
    return { box, faces, left: Option.none(), right: Option.none() };
  }
  const mid = Math.floor(faces.length / TWICE);
  const left = buildNode(geometry, faces.slice(NOTHING, mid));
  const right = buildNode(geometry, faces.slice(mid));
  return { box, faces: [], left: Option.some(left), right: Option.some(right) };
};

export const buildGeometryBvh = (geometry: BufferGeometry): BvhNode => {
  const count = countGeometryFaces(geometry);
  const faces: number[] = [];
  for (let idx = 0; idx < count; idx += STEP) {
    faces.push(idx);
  }
  return buildNode(geometry, faces);
};

const collectLeafHits = (
  ctx: Readonly<{ geometry: BufferGeometry; ray: RayDescriptor; backfaceCulling: boolean }>,
  faces: readonly number[],
): readonly RaycastHit[] => {
  const found: RaycastHit[] = [];
  for (const face of faces) {
    const tri = readTriangle(ctx.geometry, face);
    if (Option.isSome(tri)) {
      const hit = rayIntersectTriangle(ctx.ray, tri.value, ctx.backfaceCulling);
      if (Option.isSome(hit)) {
        found.push({ ...hit.value, faceIndex: face, instanceId: 0 });
      }
    }
  }
  return found;
};

const traverseBvh = (
  ctx: Readonly<{ geometry: BufferGeometry; ray: RayDescriptor; backfaceCulling: boolean }>,
  node: BvhNode,
): readonly RaycastHit[] => {
  if (Option.isNone(rayIntersectBox3(ctx.ray, node.box))) {
    return [];
  }
  const hits: RaycastHit[] = [];
  if (Option.isSome(node.left)) {
    hits.push(...traverseBvh(ctx, node.left.value));
  }
  if (Option.isSome(node.right)) {
    hits.push(...traverseBvh(ctx, node.right.value));
  }
  hits.push(...collectLeafHits(ctx, node.faces));
  return hits;
};

export const raycastBvh = (
  geometry: BufferGeometry,
  bvh: BvhNode,
  options: Readonly<{ ray: RayDescriptor; backfaceCulling?: boolean }>,
): readonly RaycastHit[] =>
  sortHits(
    traverseBvh(
      { geometry, ray: options.ray, backfaceCulling: options.backfaceCulling ?? false },
      bvh,
    ),
  );

export const pointerNormalizedStream = <Evt extends Readonly<{ clientX: number; clientY: number }>>(
  events: Stream.Stream<Evt>,
  rect: Readonly<{ left: number; top: number; width: number; height: number }>,
): Stream.Stream<Readonly<{ x: number; y: number }>> =>
  events.pipe(
    Stream.map((evt) => ({
      x: ((evt.clientX - rect.left) / Math.max(Number.EPSILON, rect.width)) * TWICE - LAST_OFFSET,
      y: -(
        ((evt.clientY - rect.top) / Math.max(Number.EPSILON, rect.height)) * TWICE -
        LAST_OFFSET
      ),
    })),
  );
