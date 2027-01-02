import { vec3Cross, vec3Normalize, vec3Sub } from "@effect-three/math/math";
import {
  NOTHING,
  STEP,
  TWICE,
  VEC3_SIZE,
  WORD_BYTES,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate } from "effect";

import type { BufferGeometry } from "#/types.ts";

import type { Vec3 } from "./contract.ts";

/** @hime5 effect-three.io.exporters.stl-header-bytes */
const STL_HEADER_BYTES = 80;

/** @hime5 effect-three.io.exporters.stl-tri-bytes */
const STL_TRI_BYTES = 50;

/** @hime5 effect-three.io.exporters.float-bytes */
const FLOAT_BYTES = 4;

/** @hime5 effect-three.io.exporters.vertex-stride */
const PLY_VERTEX_BYTES = 24;

/** @hime5 effect-three.io.exporters.face-stride */
const PLY_FACE_BYTES = 13;

/** @hime5 effect-three.io.exporters.decimals */
const DECIMALS = 6;

const readPosAt = (arr: Float32Array, idx: number): Vec3 => {
  const base = idx * VEC3_SIZE;
  return {
    x: arr[base] ?? NOTHING,
    y: arr[base + Y_OFFSET] ?? NOTHING,
    zz: arr[base + Z_OFFSET] ?? NOTHING,
  };
};

const readPositionArray = (geometry: BufferGeometry): Float32Array => {
  const posAttr = geometry.attributes["position"];
  if (Predicate.isNotUndefined(posAttr) && posAttr.array instanceof Float32Array) {
    return posAttr.array;
  }
  return new Float32Array(NOTHING);
};

const readIndexList = (geometry: BufferGeometry, vertCount: number): readonly number[] => {
  const indices: number[] = [];
  if (Option.isSome(geometry.index)) {
    for (let idx = 0; idx < geometry.index.value.count; idx += STEP) {
      indices.push(geometry.index.value.array[idx] ?? NOTHING);
    }
    return indices;
  }
  for (let idx = 0; idx < vertCount; idx += STEP) {
    indices.push(idx);
  }
  return indices;
};

const readPositionsAndIndices = (
  geometry: BufferGeometry,
): Readonly<{ positions: Float32Array; indices: readonly number[] }> => {
  const positions = readPositionArray(geometry);
  return { positions, indices: readIndexList(geometry, Math.floor(positions.length / VEC3_SIZE)) };
};

const faceNormal = (pa: Vec3, pb: Vec3, pc: Vec3): Vec3 =>
  vec3Normalize(vec3Cross(vec3Sub(pb, pa), vec3Sub(pc, pa)));

const fmt = (val: number): string => val.toFixed(DECIMALS);

const formatObjLines = (
  positions: Float32Array,
  indices: readonly number[],
  objectName: string,
): readonly string[] => {
  const lines: string[] = [`o ${objectName}`];
  const vertCount = Math.floor(positions.length / VEC3_SIZE);
  for (let idx = 0; idx < vertCount; idx += STEP) {
    const pt = readPosAt(positions, idx);
    lines.push(`v ${fmt(pt.x)} ${fmt(pt.y)} ${fmt(pt.zz)}`);
  }
  for (let idx = 0; idx + Z_OFFSET < indices.length; idx += VEC3_SIZE) {
    lines.push(
      `f ${String((indices[idx] ?? NOTHING) + STEP)} ${String((indices[idx + Y_OFFSET] ?? NOTHING) + STEP)} ${String((indices[idx + Z_OFFSET] ?? NOTHING) + STEP)}`,
    );
  }
  return lines;
};

export const exportObj = (geometry: BufferGeometry, objectName = "mesh"): string => {
  const { positions, indices } = readPositionsAndIndices(geometry);
  return EffArray.join(formatObjLines(positions, indices, objectName), "\n");
};

const formatStlFacet = (pa: Vec3, pb: Vec3, pc: Vec3): readonly string[] => {
  const norm = faceNormal(pa, pb, pc);
  return [
    `  facet normal ${fmt(norm.x)} ${fmt(norm.y)} ${fmt(norm.zz)}`,
    "    outer loop",
    `      vertex ${fmt(pa.x)} ${fmt(pa.y)} ${fmt(pa.zz)}`,
    `      vertex ${fmt(pb.x)} ${fmt(pb.y)} ${fmt(pb.zz)}`,
    `      vertex ${fmt(pc.x)} ${fmt(pc.y)} ${fmt(pc.zz)}`,
    "    endloop",
    "  endfacet",
  ];
};

export const exportStlAscii = (geometry: BufferGeometry, solidName = "solid"): string => {
  const { positions, indices } = readPositionsAndIndices(geometry);
  const lines: string[] = [`solid ${solidName}`];
  for (let idx = 0; idx + Z_OFFSET < indices.length; idx += VEC3_SIZE) {
    lines.push(
      ...formatStlFacet(
        readPosAt(positions, indices[idx] ?? NOTHING),
        readPosAt(positions, indices[idx + Y_OFFSET] ?? NOTHING),
        readPosAt(positions, indices[idx + Z_OFFSET] ?? NOTHING),
      ),
    );
  }
  lines.push(`endsolid ${solidName}`);
  return EffArray.join(lines, "\n");
};

const writeVec3Le = (view: DataView, offset: number, vec: Vec3): DataView => {
  view.setFloat32(offset, vec.x, true);
  view.setFloat32(offset + FLOAT_BYTES, vec.y, true);
  view.setFloat32(offset + FLOAT_BYTES * TWICE, vec.zz, true);
  return view;
};

const writeStlTriangle = (
  view: DataView,
  off: number,
  verts: readonly [Vec3, Vec3, Vec3],
): void => {
  writeVec3Le(view, off, faceNormal(verts[X_OFFSET], verts[Y_OFFSET], verts[Z_OFFSET]));
  writeVec3Le(view, off + VEC3_SIZE * FLOAT_BYTES, verts[X_OFFSET]);
  writeVec3Le(view, off + TWICE * VEC3_SIZE * FLOAT_BYTES, verts[Y_OFFSET]);
  writeVec3Le(view, off + VEC3_SIZE * VEC3_SIZE * FLOAT_BYTES, verts[Z_OFFSET]);
};

export const exportStlBinary = (geometry: BufferGeometry): Uint8Array => {
  const { positions, indices } = readPositionsAndIndices(geometry);
  const triCount = Math.floor(indices.length / VEC3_SIZE);
  const out = new Uint8Array(STL_HEADER_BYTES + WORD_BYTES + triCount * STL_TRI_BYTES);
  const view = new DataView(out.buffer);
  view.setUint32(STL_HEADER_BYTES, triCount, true);
  for (let tri = 0; tri < triCount; tri += STEP) {
    const base = tri * VEC3_SIZE;
    writeStlTriangle(view, STL_HEADER_BYTES + WORD_BYTES + tri * STL_TRI_BYTES, [
      readPosAt(positions, indices[base] ?? NOTHING),
      readPosAt(positions, indices[base + Y_OFFSET] ?? NOTHING),
      readPosAt(positions, indices[base + Z_OFFSET] ?? NOTHING),
    ]);
  }
  return out;
};

const readNormAt = (geometry: BufferGeometry, idx: number): Vec3 => {
  const attr = geometry.attributes["normal"];
  if (Predicate.isUndefined(attr) || !(attr.array instanceof Float32Array)) {
    return { x: 0, y: 1, zz: 0 };
  }
  return readPosAt(attr.array, idx);
};

const plyHeaderLines = (
  formatLine: string,
  vertCount: number,
  triCount: number,
): readonly string[] => [
  "ply",
  formatLine,
  `element vertex ${String(vertCount)}`,
  "property float x",
  "property float y",
  "property float z",
  "property float nx",
  "property float ny",
  "property float nz",
  `element face ${String(triCount)}`,
  "property list uchar int vertex_indices",
  "end_header",
];

const formatPlyAsciiVertices = (
  geometry: BufferGeometry,
  positions: Float32Array,
  vertCount: number,
): readonly string[] => {
  const lines: string[] = [];
  for (let idx = 0; idx < vertCount; idx += STEP) {
    const pt = readPosAt(positions, idx);
    const nm = readNormAt(geometry, idx);
    lines.push(`${fmt(pt.x)} ${fmt(pt.y)} ${fmt(pt.zz)} ${fmt(nm.x)} ${fmt(nm.y)} ${fmt(nm.zz)}`);
  }
  return lines;
};

const formatPlyAsciiFaces = (indices: readonly number[], triCount: number): readonly string[] => {
  const lines: string[] = [];
  for (let tri = 0; tri < triCount; tri += STEP) {
    const base = tri * VEC3_SIZE;
    lines.push(
      `3 ${String(indices[base] ?? NOTHING)} ${String(indices[base + Y_OFFSET] ?? NOTHING)} ${String(indices[base + Z_OFFSET] ?? NOTHING)}`,
    );
  }
  return lines;
};

export const exportPlyAscii = (geometry: BufferGeometry): string => {
  const { positions, indices } = readPositionsAndIndices(geometry);
  const vertCount = Math.floor(positions.length / VEC3_SIZE);
  const triCount = Math.floor(indices.length / VEC3_SIZE);
  const lines: readonly string[] = [
    ...plyHeaderLines("format ascii 1.0", vertCount, triCount),
    ...formatPlyAsciiVertices(geometry, positions, vertCount),
    ...formatPlyAsciiFaces(indices, triCount),
  ];
  return EffArray.join(lines, "\n");
};

const writePlyBinaryVertices = (
  target: Readonly<{ view: DataView; offset: number }>,
  mesh: Readonly<{ geometry: BufferGeometry; positions: Float32Array }>,
  vertCount: number,
): void => {
  for (let idx = 0; idx < vertCount; idx += STEP) {
    const off = target.offset + idx * PLY_VERTEX_BYTES;
    writeVec3Le(target.view, off, readPosAt(mesh.positions, idx));
    writeVec3Le(target.view, off + VEC3_SIZE * FLOAT_BYTES, readNormAt(mesh.geometry, idx));
  }
};

const writePlyBinaryFaces = (
  target: Readonly<{ view: DataView; offset: number }>,
  indices: readonly number[],
  triCount: number,
): DataView => {
  for (let tri = 0; tri < triCount; tri += STEP) {
    const off = target.offset + tri * PLY_FACE_BYTES;
    const base = tri * VEC3_SIZE;
    target.view.setUint8(off, VEC3_SIZE);
    target.view.setInt32(off + STEP, indices[base] ?? NOTHING, true);
    target.view.setInt32(off + STEP + FLOAT_BYTES, indices[base + Y_OFFSET] ?? NOTHING, true);
    target.view.setInt32(
      off + STEP + FLOAT_BYTES * TWICE,
      indices[base + Z_OFFSET] ?? NOTHING,
      true,
    );
  }
  return target.view;
};

const writePlyBinaryBody = (
  view: DataView,
  bodyStart: number,
  mesh: Readonly<{ geometry: BufferGeometry; positions: Float32Array; indices: readonly number[] }>,
): void => {
  const vertCount = Math.floor(mesh.positions.length / VEC3_SIZE);
  const triCount = Math.floor(mesh.indices.length / VEC3_SIZE);
  writePlyBinaryVertices({ view, offset: bodyStart }, mesh, vertCount);
  writePlyBinaryFaces(
    { view, offset: bodyStart + vertCount * PLY_VERTEX_BYTES },
    mesh.indices,
    triCount,
  );
};

export const exportPlyBinary = (geometry: BufferGeometry): Uint8Array => {
  const { positions, indices } = readPositionsAndIndices(geometry);
  const vertCount = Math.floor(positions.length / VEC3_SIZE);
  const triCount = Math.floor(indices.length / VEC3_SIZE);
  const header = `${EffArray.join(plyHeaderLines("format binary_little_endian 1.0", vertCount, triCount), "\n")}\n`;
  const headerBytes = new TextEncoder().encode(header);
  const out = new Uint8Array(
    headerBytes.length + vertCount * PLY_VERTEX_BYTES + triCount * PLY_FACE_BYTES,
  );
  out.set(headerBytes, NOTHING);
  writePlyBinaryBody(new DataView(out.buffer), headerBytes.length, {
    geometry,
    positions,
    indices,
  });
  return out;
};
