import {
  mat3FromMat4,
  mat3NormalMatrix,
  vec3,
  vec3Add,
  vec3ApplyMat3,
  vec3ApplyMat4,
  vec3Cross,
  vec3Dot,
  vec3Normalize,
  vec3Scale,
  vec3Sub,
} from "@effect-three/math/math";
import {
  NOTHING,
  STEP,
  TWICE,
  VEC3_SIZE,
  VEC4_SIZE,
  WHOLE,
  W_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Array as EffArray, Option, Record as EffRecord } from "effect";

import type {
  BufferAttribute,
  BufferGeometry,
  GeometryGroup,
  Mat4,
  NumericTypedArray,
  Vec3,
} from "#/types.ts";

import type { Mat3 } from "./mat3.ts";
import {
  bufferAttribute,
  bufferGeometry,
  computeBoundingBox,
  forEachTriangle,
  readVec3,
  withBounds,
  writeVec3,
} from "./mesh-helpers.ts";

/** @hime5 effect-three.geometry.attributes.interleaved */
interface InterleavedBuffer {
  readonly array: NumericTypedArray;
  readonly stride: number;
  readonly count: number;
}

const allocIntArray = (
  source: NumericTypedArray,
  length: number,
): Option.Option<NumericTypedArray> => {
  if (source instanceof Uint32Array) {
    return Option.some(new Uint32Array(length));
  }
  if (source instanceof Uint16Array) {
    return Option.some(new Uint16Array(length));
  }
  if (source instanceof Int32Array) {
    return Option.some(new Int32Array(length));
  }
  if (source instanceof Int16Array) {
    return Option.some(new Int16Array(length));
  }
  return Option.none();
};

const allocSameArray = (source: NumericTypedArray, length: number): NumericTypedArray => {
  if (source instanceof Float64Array) {
    return new Float64Array(length);
  }
  const intArr = allocIntArray(source, length);
  if (Option.isSome(intArr)) {
    return intArr.value;
  }
  if (source instanceof Uint8Array) {
    return new Uint8Array(length);
  }
  if (source instanceof Int8Array) {
    return new Int8Array(length);
  }
  return new Float32Array(length);
};

export const interleavedBuffer = (array: NumericTypedArray, stride: number): InterleavedBuffer => ({
  array,
  stride,
  count: Math.floor(array.length / stride),
});

const accumulateVec3 = (target: Float32Array, vert: number, value: Vec3): Float32Array => {
  const off = vert * VEC3_SIZE;
  target[off] = (target[off] ?? NOTHING) + value.x;
  target[off + Y_OFFSET] = (target[off + Y_OFFSET] ?? NOTHING) + value.y;
  target[off + Z_OFFSET] = (target[off + Z_OFFSET] ?? NOTHING) + value.zz;
  return target;
};

const normalizeVec3Buffer = (buffer: Float32Array, vertCount: number): void => {
  for (let vert = 0; vert < vertCount; vert += STEP) {
    const unit = vec3Normalize(readVec3(buffer, vert));
    writeVec3(buffer, vert, unit);
  }
};

export const computeVertexNormals = (geometry: BufferGeometry): BufferGeometry => {
  const pos = EffRecord.get(geometry.attributes, "position");
  if (Option.isNone(pos)) {
    return geometry;
  }
  const normals = new Float32Array(pos.value.array.length);
  forEachTriangle(geometry, ([i0, i1, i2]) => {
    const e1 = vec3Sub(readVec3(pos.value.array, i2), readVec3(pos.value.array, i1));
    const e2 = vec3Sub(readVec3(pos.value.array, i0), readVec3(pos.value.array, i1));
    const face = vec3Cross(e1, e2);
    accumulateVec3(normals, i0, face);
    accumulateVec3(normals, i1, face);
    accumulateVec3(normals, i2, face);
  });
  normalizeVec3Buffer(normals, pos.value.count);
  return {
    ...geometry,
    attributes: { ...geometry.attributes, normal: bufferAttribute(normals, VEC3_SIZE) },
  };
};

const uvDelta = (
  uv: NumericTypedArray,
  from: number,
  to: number,
): Readonly<{ du: number; dv: number }> => ({
  du: (uv[to * TWICE] ?? NOTHING) - (uv[from * TWICE] ?? NOTHING),
  dv: (uv[to * TWICE + Y_OFFSET] ?? NOTHING) - (uv[from * TWICE + Y_OFFSET] ?? NOTHING),
});

const tangentBasis = (
  edges: readonly [Vec3, Vec3],
  uvDeltas: readonly [Readonly<{ du: number; dv: number }>, Readonly<{ du: number; dv: number }>],
): Readonly<{ sDir: Vec3; tDir: Vec3 }> => {
  const [edge1, edge2] = edges;
  const [d1, d2] = uvDeltas;
  const det = d1.du * d2.dv - d2.du * d1.dv;
  let invDet = 0;
  if (det !== NOTHING) {
    invDet = WHOLE / det;
  }
  return {
    sDir: vec3(
      (d2.dv * edge1.x - d1.dv * edge2.x) * invDet,
      (d2.dv * edge1.y - d1.dv * edge2.y) * invDet,
      (d2.dv * edge1.zz - d1.dv * edge2.zz) * invDet,
    ),
    tDir: vec3(
      (d1.du * edge2.x - d2.du * edge1.x) * invDet,
      (d1.du * edge2.y - d2.du * edge1.y) * invDet,
      (d1.du * edge2.zz - d2.du * edge1.zz) * invDet,
    ),
  };
};

const accumulateTriangleTangents = (
  src: Readonly<{ pos: NumericTypedArray; uv: NumericTypedArray }>,
  tri: readonly [number, number, number],
  targets: Readonly<{ tan1: Float32Array; tan2: Float32Array }>,
): void => {
  const [i0, i1, i2] = tri;
  const p0 = readVec3(src.pos, i0);
  const edges: readonly [Vec3, Vec3] = [
    vec3Sub(readVec3(src.pos, i1), p0),
    vec3Sub(readVec3(src.pos, i2), p0),
  ];
  const basis = tangentBasis(edges, [uvDelta(src.uv, i0, i1), uvDelta(src.uv, i0, i2)]);
  for (const vert of tri) {
    accumulateVec3(targets.tan1, vert, basis.sDir);
    accumulateVec3(targets.tan2, vert, basis.tDir);
  }
};

const writeOrthoTangent = (
  out: Float32Array,
  vert: number,
  basis: Readonly<{ normal: Vec3; rawT: Vec3; rawB: Vec3 }>,
): Float32Array => {
  const proj = vec3Scale(basis.normal, vec3Dot(basis.normal, basis.rawT));
  const ortho = vec3Normalize(vec3Sub(basis.rawT, proj));
  let handedness = 1;
  if (vec3Dot(vec3Cross(basis.normal, basis.rawT), basis.rawB) < NOTHING) {
    handedness = -WHOLE;
  }
  out.set([ortho.x, ortho.y, ortho.zz, handedness], vert * VEC4_SIZE);
  return out;
};

const orthogonalizeTangents = (
  normArray: NumericTypedArray,
  sources: Readonly<{ tan1: Float32Array; tan2: Float32Array }>,
  vertCount: number,
): Float32Array => {
  const tangents = new Float32Array(vertCount * VEC4_SIZE);
  for (let vert = 0; vert < vertCount; vert += STEP) {
    writeOrthoTangent(tangents, vert, {
      normal: readVec3(normArray, vert),
      rawT: readVec3(sources.tan1, vert),
      rawB: readVec3(sources.tan2, vert),
    });
  }
  return tangents;
};

export const computeTangents = (geometry: BufferGeometry): BufferGeometry => {
  const pos = EffRecord.get(geometry.attributes, "position");
  const uvAttr = EffRecord.get(geometry.attributes, "uv");
  const normAttr = EffRecord.get(geometry.attributes, "normal");
  if (Option.isNone(pos) || Option.isNone(uvAttr) || Option.isNone(normAttr)) {
    return geometry;
  }
  const tan1 = new Float32Array(pos.value.count * VEC3_SIZE);
  const tan2 = new Float32Array(pos.value.count * VEC3_SIZE);
  forEachTriangle(geometry, (tri) => {
    accumulateTriangleTangents({ pos: pos.value.array, uv: uvAttr.value.array }, tri, {
      tan1,
      tan2,
    });
  });
  const tangents = orthogonalizeTangents(normAttr.value.array, { tan1, tan2 }, pos.value.count);
  return {
    ...geometry,
    attributes: { ...geometry.attributes, tangent: bufferAttribute(tangents, VEC4_SIZE) },
  };
};

const transformPositions = (pos: BufferAttribute, mat: Mat4): BufferAttribute => {
  const next = new Float32Array(pos.array.length);
  for (let index = 0; index < pos.count; index += STEP) {
    writeVec3(next, index, vec3ApplyMat4(readVec3(pos.array, index), mat));
  }
  return bufferAttribute(next, VEC3_SIZE);
};

const transformNormals = (norm: BufferAttribute, mat: Mat4): BufferAttribute => {
  const normalMat = mat3NormalMatrix(mat);
  const next = new Float32Array(norm.array.length);
  for (let index = 0; index < norm.count; index += STEP) {
    const transformed = vec3ApplyMat3(readVec3(norm.array, index), normalMat);
    writeVec3(next, index, vec3Normalize(transformed));
  }
  return bufferAttribute(next, VEC3_SIZE);
};

const transformTangentSlot = (
  tan: BufferAttribute,
  upper: Mat3,
  slot: Readonly<{ index: number; next: Float32Array }>,
): void => {
  const off = slot.index * VEC4_SIZE;
  const dir = vec3Normalize(vec3ApplyMat3(readVec3(tan.array, slot.index, VEC4_SIZE), upper));
  slot.next[off] = dir.x;
  slot.next[off + Y_OFFSET] = dir.y;
  slot.next[off + Z_OFFSET] = dir.zz;
  slot.next[off + W_OFFSET] = tan.array[off + W_OFFSET] ?? WHOLE;
};

const transformTangents = (tan: BufferAttribute, mat: Mat4): BufferAttribute => {
  const upper = mat3FromMat4(mat);
  const next = new Float32Array(tan.array.length);
  for (let index = 0; index < tan.count; index += STEP) {
    transformTangentSlot(tan, upper, { index, next });
  }
  return bufferAttribute(next, VEC4_SIZE);
};

const applyOptionalAttr = (
  geometry: BufferGeometry,
  name: string,
  transform: (attr: BufferAttribute) => BufferAttribute,
): Readonly<Record<string, BufferAttribute>> => {
  const found = EffRecord.get(geometry.attributes, name);
  if (Option.isSome(found)) {
    return { [name]: transform(found.value) };
  }
  return {};
};

export const applyMatrix4ToGeometry = (geometry: BufferGeometry, mat: Mat4): BufferGeometry => {
  const pos = EffRecord.get(geometry.attributes, "position");
  if (Option.isNone(pos)) {
    return geometry;
  }
  const nextAttrs: Record<string, BufferAttribute> = {
    ...geometry.attributes,
    position: transformPositions(pos.value, mat),
    ...applyOptionalAttr(geometry, "normal", (attr) => transformNormals(attr, mat)),
    ...applyOptionalAttr(geometry, "tangent", (attr) => transformTangents(attr, mat)),
  };
  return withBounds({ ...geometry, attributes: nextAttrs });
};

const expandIndexedAttribute = (attr: BufferAttribute, idx: BufferAttribute): BufferAttribute => {
  const out = allocSameArray(attr.array, idx.count * attr.itemSize);
  for (let step = 0; step < idx.count; step += STEP) {
    const srcVert = idx.array[step] ?? NOTHING;
    for (let comp = 0; comp < attr.itemSize; comp += STEP) {
      out[step * attr.itemSize + comp] = attr.array[srcVert * attr.itemSize + comp] ?? NOTHING;
    }
  }
  return bufferAttribute(out, attr.itemSize, { normalized: attr.normalized });
};

export const toNonIndexed = (geometry: BufferGeometry): BufferGeometry => {
  if (Option.isNone(geometry.index)) {
    return geometry;
  }
  const idx = geometry.index.value;
  const nextAttrs: Record<string, BufferAttribute> = {};
  for (const [name, attr] of EffRecord.toEntries(geometry.attributes)) {
    nextAttrs[name] = expandIndexedAttribute(attr, idx);
  }
  return { ...geometry, attributes: nextAttrs, index: Option.none() };
};

const positionCountOf = (item: BufferGeometry): number =>
  Option.match(EffRecord.get(item.attributes, "position"), {
    onNone: () => NOTHING,
    onSome: (attr) => attr.count,
  });

const mergeSingleAttribute = (
  normalized: readonly BufferGeometry[],
  spec: Readonly<{ name: string; firstAttr: BufferAttribute }>,
  totalVertices: number,
): BufferAttribute => {
  const merged = allocSameArray(spec.firstAttr.array, totalVertices * spec.firstAttr.itemSize);
  let cursor = 0;
  for (const item of normalized) {
    const attr = EffRecord.get(item.attributes, spec.name);
    if (Option.isSome(attr)) {
      merged.set(attr.value.array, cursor);
    }
    cursor += positionCountOf(item) * spec.firstAttr.itemSize;
  }
  return bufferAttribute(merged, spec.firstAttr.itemSize, {
    normalized: spec.firstAttr.normalized,
  });
};

const mergeAttributeArrays = (
  normalized: readonly BufferGeometry[],
  firstNorm: BufferGeometry,
  totalVertices: number,
): Record<string, BufferAttribute> => {
  const nextAttrs: Record<string, BufferAttribute> = {};
  for (const [name, firstAttr] of EffRecord.toEntries(firstNorm.attributes)) {
    nextAttrs[name] = mergeSingleAttribute(normalized, { name, firstAttr }, totalVertices);
  }
  return nextAttrs;
};

const collectItemIndices = (item: BufferGeometry, vertexOffset: number): readonly number[] => {
  if (Option.isNone(item.index)) {
    return [];
  }
  const out: number[] = [];
  const idx = item.index.value;
  for (let step = 0; step < idx.count; step += STEP) {
    out.push((idx.array[step] ?? NOTHING) + vertexOffset);
  }
  return out;
};

const shiftedGroups = (item: BufferGeometry, drawBase: number): readonly GeometryGroup[] => {
  const out: GeometryGroup[] = [];
  for (const group of item.groups) {
    out.push({ ...group, start: drawBase + group.start });
  }
  return out;
};

const mergeStepBase = (allIndexed: boolean, vertexOffset: number, indexOffset: number): number => {
  if (allIndexed) {
    return indexOffset;
  }
  return vertexOffset;
};

const mergeIndicesAndGroups = (
  normalized: readonly BufferGeometry[],
  allIndexed: boolean,
): Readonly<{ indices: readonly number[]; groups: readonly GeometryGroup[] }> => {
  const indices: number[] = [];
  const groups: GeometryGroup[] = [];
  let vertexOffset = 0;
  for (const item of normalized) {
    groups.push(...shiftedGroups(item, mergeStepBase(allIndexed, vertexOffset, indices.length)));
    if (allIndexed) {
      indices.push(...collectItemIndices(item, vertexOffset));
    }
    vertexOffset += positionCountOf(item);
  }
  return { indices, groups };
};

const hasAllIndices = (geometries: readonly BufferGeometry[]): boolean => {
  for (const item of geometries) {
    if (Option.isNone(item.index)) {
      return false;
    }
  }
  return true;
};

const normalizeGeometries = (
  geometries: readonly BufferGeometry[],
): Readonly<{ normalized: readonly BufferGeometry[]; allIndexed: boolean }> => {
  const allIndexed = hasAllIndices(geometries);
  if (allIndexed) {
    return { normalized: geometries, allIndexed };
  }
  const normalized: BufferGeometry[] = [];
  for (const item of geometries) {
    normalized.push(toNonIndexed(item));
  }
  return { normalized, allIndexed };
};

const totalVertexCount = (geometries: readonly BufferGeometry[]): number => {
  let total = 0;
  for (const item of geometries) {
    total += positionCountOf(item);
  }
  return total;
};

const mergeIndexOption = (
  allIndexed: boolean,
  indices: readonly number[],
): Option.Option<BufferAttribute> => {
  if (allIndexed) {
    return Option.some(bufferAttribute(new Uint32Array(indices), WHOLE));
  }
  return Option.none();
};

export const mergeGeometries = (geometries: readonly BufferGeometry[]): BufferGeometry => {
  const first = EffArray.get(geometries, NOTHING);
  if (Option.isNone(first)) {
    return bufferGeometry({});
  }
  const { normalized, allIndexed } = normalizeGeometries(geometries);
  const firstNorm = Option.getOrElse(EffArray.get(normalized, NOTHING), () => first.value);
  const nextAttrs = mergeAttributeArrays(normalized, firstNorm, totalVertexCount(normalized));
  const { indices, groups } = mergeIndicesAndGroups(normalized, allIndexed);
  return withBounds(
    bufferGeometry(nextAttrs, { index: mergeIndexOption(allIndexed, indices), groups }),
  );
};

export const translateGeometry = (geometry: BufferGeometry, offset: Vec3): BufferGeometry => {
  const pos = EffRecord.get(geometry.attributes, "position");
  if (Option.isNone(pos)) {
    return geometry;
  }
  const shifted = new Float32Array(pos.value.array.length);
  for (let index = 0; index < pos.value.count; index += STEP) {
    const pt = readVec3(pos.value.array, index);
    writeVec3(shifted, index, vec3(pt.x + offset.x, pt.y + offset.y, pt.zz + offset.zz));
  }
  return withBounds({
    ...geometry,
    attributes: { ...geometry.attributes, position: bufferAttribute(shifted, VEC3_SIZE) },
  });
};

export const centerGeometry = (geometry: BufferGeometry): BufferGeometry => {
  const box = computeBoundingBox(geometry);
  const shift = vec3Add(box.min, box.max);
  const half = WHOLE / TWICE;
  return translateGeometry(geometry, vec3(-shift.x * half, -shift.y * half, -shift.zz * half));
};
