import {
  box3Center,
  box3Empty,
  box3ExpandByPoint,
  vec3,
  vec3DistanceSq,
} from "@effect-three/math/math";
import {
  NOTHING,
  NO_ITEMS,
  STEP,
  VEC2_SIZE,
  VEC3_SIZE,
  WHOLE,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Option, Predicate, Record as EffRecord } from "effect";

import type {
  BufferAttribute,
  BufferGeometry,
  GeometryGroup,
  NumericTypedArray,
  Sphere,
  Vec3,
} from "#/types.ts";

export const readVec3 = (array: NumericTypedArray, vert: number, stride = VEC3_SIZE): Vec3 => {
  const off = vert * stride;
  return vec3(
    array[off] ?? NOTHING,
    array[off + Y_OFFSET] ?? NOTHING,
    array[off + Z_OFFSET] ?? NOTHING,
  );
};

export const writeVec3 = (target: Float32Array, vert: number, value: Vec3): Float32Array => {
  const off = vert * VEC3_SIZE;
  target[off] = value.x;
  target[off + Y_OFFSET] = value.y;
  target[off + Z_OFFSET] = value.zz;
  return target;
};

const triangleVertexAt = (indexAttr: Option.Option<BufferAttribute>, offset: number): number => {
  if (Option.isSome(indexAttr)) {
    return indexAttr.value.array[offset] ?? NOTHING;
  }
  return offset;
};

export const forEachTriangle = (
  geometry: BufferGeometry,
  visit: (tri: readonly [number, number, number], index: number) => void,
): BufferGeometry => {
  const pos = EffRecord.get(geometry.attributes, "position");
  if (Option.isNone(pos)) {
    return geometry;
  }
  const { count } = Option.getOrElse(geometry.index, () => pos.value);
  const triCount = Math.floor(count / VEC3_SIZE);
  for (let tri = 0; tri < triCount; tri += STEP) {
    const base = tri * VEC3_SIZE;
    visit(
      [
        triangleVertexAt(geometry.index, base),
        triangleVertexAt(geometry.index, base + STEP),
        triangleVertexAt(geometry.index, base + Z_OFFSET),
      ],
      tri,
    );
  }
  return geometry;
};

export const bufferAttribute = (
  array: NumericTypedArray,
  itemSize: number,
  options: Readonly<{
    normalized?: boolean;
    usage?: BufferAttribute["usage"];
    stepMode?: BufferAttribute["stepMode"];
    dynamic?: boolean;
  }> = {},
): BufferAttribute => {
  const usage = options.usage ?? "static-draw";
  return {
    array,
    itemSize,
    normalized: options.normalized ?? false,
    count: Math.floor(array.length / itemSize),
    usage,
    stepMode: options.stepMode ?? "vertex",
    dynamic: options.dynamic ?? usage === "dynamic-draw",
  };
};

const mergeExtraAttributes = (
  attributes: Readonly<Record<string, BufferAttribute>>,
  extraAttributes?: Readonly<Record<string, BufferAttribute>>,
): Readonly<Record<string, BufferAttribute>> => {
  if (Predicate.isUndefined(extraAttributes)) {
    return attributes;
  }
  return { ...attributes, ...extraAttributes };
};

export const bufferGeometry = (
  attributes: Readonly<Record<string, BufferAttribute>>,
  options: Readonly<{
    extraAttributes?: Readonly<Record<string, BufferAttribute>>;
    index?: Option.Option<BufferAttribute>;
    groups?: readonly GeometryGroup[];
    drawRange?: BufferGeometry["drawRange"];
    instanceCount?: number;
  }> = {},
): BufferGeometry => {
  let result: BufferGeometry = {
    attributes: mergeExtraAttributes(attributes, options.extraAttributes),
    index: options.index ?? Option.none(),
    groups: options.groups ?? [],
    boundingBox: Option.none(),
    boundingSphere: Option.none(),
  };
  if (Predicate.isNotUndefined(options.extraAttributes)) {
    result = { ...result, extraAttributes: options.extraAttributes };
  }
  if (Predicate.isNotUndefined(options.drawRange)) {
    result = { ...result, drawRange: options.drawRange };
  }
  if (Predicate.isNotUndefined(options.instanceCount)) {
    result = { ...result, instanceCount: options.instanceCount };
  }
  return result;
};

export const computeBoundingBox = (geometry: BufferGeometry): ReturnType<typeof box3Empty> => {
  const pos = EffRecord.get(geometry.attributes, "position");
  if (Option.isNone(pos)) {
    return box3Empty();
  }
  let box = box3Empty();
  for (let index = 0; index < pos.value.count; index += STEP) {
    box = box3ExpandByPoint(box, readVec3(pos.value.array, index, pos.value.itemSize));
  }
  return box;
};

const maxRadiusSqFrom = (pos: BufferAttribute, center: Vec3): number => {
  let maxRadiusSq = 0;
  for (let index = 0; index < pos.count; index += STEP) {
    const distSq = vec3DistanceSq(center, readVec3(pos.array, index, pos.itemSize));
    if (distSq > maxRadiusSq) {
      maxRadiusSq = distSq;
    }
  }
  return maxRadiusSq;
};

export const computeBoundingSphere = (geometry: BufferGeometry): Sphere => {
  const pos = EffRecord.get(geometry.attributes, "position");
  if (Option.isNone(pos) || pos.value.count === NO_ITEMS) {
    return { center: vec3(), radius: -WHOLE };
  }
  const center = box3Center(
    geometry.boundingBox.pipe(Option.getOrElse(() => computeBoundingBox(geometry))),
  );
  return { center, radius: Math.sqrt(maxRadiusSqFrom(pos.value, center)) };
};

export const withBounds = (geometry: BufferGeometry): BufferGeometry => {
  const box = computeBoundingBox(geometry);
  const base: BufferGeometry = { ...geometry, boundingBox: Option.some(box) };
  return { ...base, boundingSphere: Option.some(computeBoundingSphere(base)) };
};

export const buildIndexedGeometry = (
  data: Readonly<{
    positions: readonly number[];
    uvs: readonly number[];
    indices: readonly number[];
    normals?: readonly number[];
    groups?: readonly GeometryGroup[];
  }>,
): BufferGeometry => {
  const attributes: Record<string, BufferAttribute> = {
    position: bufferAttribute(new Float32Array(data.positions), VEC3_SIZE),
    uv: bufferAttribute(new Float32Array(data.uvs), VEC2_SIZE),
  };
  if (Predicate.isNotUndefined(data.normals)) {
    attributes["normal"] = bufferAttribute(new Float32Array(data.normals), VEC3_SIZE);
  }
  const indexAttr = bufferAttribute(new Uint32Array(data.indices), WHOLE);
  return withBounds(
    bufferGeometry(attributes, { index: Option.some(indexAttr), groups: data.groups ?? [] }),
  );
};

/** @hime5 effect-three.geometry.mesh-helpers.mesh-buffers */
export interface MeshBuffers {
  readonly positions: readonly number[];
  readonly normals: readonly number[];
  readonly uvs: readonly number[];
  readonly indices: readonly number[];
}

export const emitGridTriangles = (
  rows: number,
  cols: number,
  offset = NOTHING,
): readonly number[] => {
  const indices: number[] = [];
  const stride = cols + STEP;
  for (let row = 0; row < rows - STEP; row += STEP) {
    for (let col = 0; col < cols; col += STEP) {
      const i0 = offset + row * stride + col;
      const i1 = offset + (row + STEP) * stride + col;
      const i2 = offset + (row + STEP) * stride + col + STEP;
      const i3 = offset + row * stride + col + STEP;
      indices.push(i0, i1, i3, i1, i2, i3);
    }
  }
  return indices;
};

/** @hime5 effect-three.geometry.mesh-helpers.vertex-strip */
export interface VertexStrip {
  readonly positions: readonly number[];
  readonly normals: readonly number[];
  readonly uvs: readonly number[];
}

export const collectAttrStrips = (
  rowCount: number,
  buildRow: (row: number) => VertexStrip,
): VertexStrip => {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (let row = 0; row < rowCount; row += STEP) {
    const strip = buildRow(row);
    positions.push(...strip.positions);
    normals.push(...strip.normals);
    uvs.push(...strip.uvs);
  }
  return { positions, normals, uvs };
};

export const buildIndexed = (
  buffers: MeshBuffers,
  groups?: readonly GeometryGroup[],
): BufferGeometry => {
  if (Predicate.isNotUndefined(groups)) {
    return buildIndexedGeometry({ ...buffers, groups });
  }
  return buildIndexedGeometry(buffers);
};
