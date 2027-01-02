import { NOTHING, STEP, VEC2_SIZE, VEC3_SIZE, WHOLE, Y_OFFSET } from "@effect-three/numbers";
import { Option, Record as EffRecord } from "effect";

import { floatComponents } from "#/renderer/scene-input/index.ts";

import type { BufferGeometry } from "./scene-collect.ts";

/** @hime5 effect-three.renderer.scene-collect.extracted-geometry */
export interface ExtractedGeometry {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
  readonly vertexCount: number;
  readonly indexCount: number;
}

const upwardNormals = (vertexCount: number): Float32Array => {
  const out = new Float32Array(vertexCount * VEC3_SIZE);
  for (let idx = 0; idx < vertexCount; idx += STEP) {
    out[idx * VEC3_SIZE + Y_OFFSET] = WHOLE;
  }
  return out;
};

const buildIndices = (geometry: BufferGeometry, vertexCount: number): Uint32Array => {
  if (Option.isSome(geometry.index)) {
    const raw = geometry.index.value.array;
    if (raw instanceof Uint32Array) {
      return raw;
    }
    return Uint32Array.from(raw);
  }
  const seq = new Uint32Array(vertexCount);
  for (let idx = 0; idx < vertexCount; idx += STEP) {
    seq[idx] = idx;
  }
  return seq;
};

const resolveNormals = (geometry: BufferGeometry, vertexCount: number): Float32Array => {
  const normAttr = EffRecord.get(geometry.attributes, "normal");
  if (Option.isSome(normAttr)) {
    return floatComponents(normAttr.value, VEC3_SIZE);
  }
  return upwardNormals(vertexCount);
};

const resolveUvs = (geometry: BufferGeometry, vertexCount: number): Float32Array => {
  const uvAttr = EffRecord.get(geometry.attributes, "uv");
  if (Option.isSome(uvAttr)) {
    return floatComponents(uvAttr.value, VEC2_SIZE);
  }
  return new Float32Array(vertexCount * VEC2_SIZE);
};

const emptyGeometryData = (): ExtractedGeometry => {
  const emptyF = new Float32Array(NOTHING);
  return {
    positions: emptyF,
    normals: emptyF,
    uvs: emptyF,
    indices: new Uint32Array(NOTHING),
    vertexCount: 0,
    indexCount: 0,
  };
};

export const extractGeometryData = (geometry: BufferGeometry): ExtractedGeometry => {
  const posAttr = EffRecord.get(geometry.attributes, "position");
  if (Option.isNone(posAttr)) {
    return emptyGeometryData();
  }
  const vertexCount = posAttr.value.count;
  const indices = buildIndices(geometry, vertexCount);
  return {
    positions: floatComponents(posAttr.value, VEC3_SIZE),
    normals: resolveNormals(geometry, vertexCount),
    uvs: resolveUvs(geometry, vertexCount),
    indices,
    vertexCount,
    indexCount: indices.length,
  };
};
