import { FOUR, ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { vec3Cross, vec3Normalize, vec3Sub } from "@effect-three/math/math";
import { Array as EffArray, Option, Predicate } from "effect";

import type { BufferGeometry, Vec3 } from "#/types.ts";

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
  const base = idx * THREE;
  return { x: arr[base] ?? ZERO, y: arr[base + ONE] ?? ZERO, zz: arr[base + TWO] ?? ZERO };
};

const readPositionArray = (geometry: BufferGeometry): Float32Array => {
  const posAttr = geometry.attributes["position"];
  if (Predicate.isNotUndefined(posAttr) && posAttr.array instanceof Float32Array) {
    return posAttr.array;
  }
  return new Float32Array(ZERO);
};

const readIndexList = (geometry: BufferGeometry, vertCount: number): readonly number[] => {
  const indices: number[] = [];
  if (Option.isSome(geometry.index)) {
    for (let idx = ZERO; idx < geometry.index.value.count; idx += ONE) {
      indices.push(geometry.index.value.array[idx] ?? ZERO);
    }
    return indices;
  }
  for (let idx = ZERO; idx < vertCount; idx += ONE) {
    indices.push(idx);
  }
  return indices;
};

const readPositionsAndIndices = (
  geometry: BufferGeometry,
): Readonly<{ positions: Float32Array; indices: readonly number[] }> => {
  const positions = readPositionArray(geometry);
  return { positions, indices: readIndexList(geometry, Math.floor(positions.length / THREE)) };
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
  const vertCount = Math.floor(positions.length / THREE);
  for (let idx = ZERO; idx < vertCount; idx += ONE) {
    const pt = readPosAt(positions, idx);
    lines.push(`v ${fmt(pt.x)} ${fmt(pt.y)} ${fmt(pt.zz)}`);
  }
  for (let idx = ZERO; idx + TWO < indices.length; idx += THREE) {
    lines.push(
      `f ${String((indices[idx] ?? ZERO) + ONE)} ${String((indices[idx + ONE] ?? ZERO) + ONE)} ${String((indices[idx + TWO] ?? ZERO) + ONE)}`,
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
  for (let idx = ZERO; idx + TWO < indices.length; idx += THREE) {
    lines.push(
      ...formatStlFacet(
        readPosAt(positions, indices[idx] ?? ZERO),
        readPosAt(positions, indices[idx + ONE] ?? ZERO),
        readPosAt(positions, indices[idx + TWO] ?? ZERO),
      ),
    );
  }
  lines.push(`endsolid ${solidName}`);
  return EffArray.join(lines, "\n");
};

const writeVec3Le = (view: DataView, offset: number, vec: Vec3): void => {
  view.setFloat32(offset, vec.x, true);
  view.setFloat32(offset + FLOAT_BYTES, vec.y, true);
  view.setFloat32(offset + FLOAT_BYTES * TWO, vec.zz, true);
};

const writeStlTriangle = (
  view: DataView,
  off: number,
  verts: readonly [Vec3, Vec3, Vec3],
): void => {
  writeVec3Le(view, off, faceNormal(verts[ZERO], verts[ONE], verts[TWO]));
  writeVec3Le(view, off + THREE * FLOAT_BYTES, verts[ZERO]);
  writeVec3Le(view, off + TWO * THREE * FLOAT_BYTES, verts[ONE]);
  writeVec3Le(view, off + THREE * THREE * FLOAT_BYTES, verts[TWO]);
};

export const exportStlBinary = (geometry: BufferGeometry): Uint8Array => {
  const { positions, indices } = readPositionsAndIndices(geometry);
  const triCount = Math.floor(indices.length / THREE);
  const out = new Uint8Array(STL_HEADER_BYTES + FOUR + triCount * STL_TRI_BYTES);
  const view = new DataView(out.buffer);
  view.setUint32(STL_HEADER_BYTES, triCount, true);
  for (let tri = ZERO; tri < triCount; tri += ONE) {
    const base = tri * THREE;
    writeStlTriangle(view, STL_HEADER_BYTES + FOUR + tri * STL_TRI_BYTES, [
      readPosAt(positions, indices[base] ?? ZERO),
      readPosAt(positions, indices[base + ONE] ?? ZERO),
      readPosAt(positions, indices[base + TWO] ?? ZERO),
    ]);
  }
  return out;
};

const readNormAt = (geometry: BufferGeometry, idx: number): Vec3 => {
  const attr = geometry.attributes["normal"];
  if (Predicate.isUndefined(attr) || !(attr.array instanceof Float32Array)) {
    return { x: ZERO, y: ONE, zz: ZERO };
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
  for (let idx = ZERO; idx < vertCount; idx += ONE) {
    const pt = readPosAt(positions, idx);
    const nm = readNormAt(geometry, idx);
    lines.push(`${fmt(pt.x)} ${fmt(pt.y)} ${fmt(pt.zz)} ${fmt(nm.x)} ${fmt(nm.y)} ${fmt(nm.zz)}`);
  }
  return lines;
};

const formatPlyAsciiFaces = (indices: readonly number[], triCount: number): readonly string[] => {
  const lines: string[] = [];
  for (let tri = ZERO; tri < triCount; tri += ONE) {
    const base = tri * THREE;
    lines.push(
      `3 ${String(indices[base] ?? ZERO)} ${String(indices[base + ONE] ?? ZERO)} ${String(indices[base + TWO] ?? ZERO)}`,
    );
  }
  return lines;
};

export const exportPlyAscii = (geometry: BufferGeometry): string => {
  const { positions, indices } = readPositionsAndIndices(geometry);
  const vertCount = Math.floor(positions.length / THREE);
  const triCount = Math.floor(indices.length / THREE);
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
  for (let idx = ZERO; idx < vertCount; idx += ONE) {
    const off = target.offset + idx * PLY_VERTEX_BYTES;
    writeVec3Le(target.view, off, readPosAt(mesh.positions, idx));
    writeVec3Le(target.view, off + THREE * FLOAT_BYTES, readNormAt(mesh.geometry, idx));
  }
};

const writePlyBinaryFaces = (
  target: Readonly<{ view: DataView; offset: number }>,
  indices: readonly number[],
  triCount: number,
): void => {
  for (let tri = ZERO; tri < triCount; tri += ONE) {
    const off = target.offset + tri * PLY_FACE_BYTES;
    const base = tri * THREE;
    target.view.setUint8(off, THREE);
    target.view.setInt32(off + ONE, indices[base] ?? ZERO, true);
    target.view.setInt32(off + ONE + FLOAT_BYTES, indices[base + ONE] ?? ZERO, true);
    target.view.setInt32(off + ONE + FLOAT_BYTES * TWO, indices[base + TWO] ?? ZERO, true);
  }
};

const writePlyBinaryBody = (
  view: DataView,
  bodyStart: number,
  mesh: Readonly<{ geometry: BufferGeometry; positions: Float32Array; indices: readonly number[] }>,
): void => {
  const vertCount = Math.floor(mesh.positions.length / THREE);
  const triCount = Math.floor(mesh.indices.length / THREE);
  writePlyBinaryVertices({ view, offset: bodyStart }, mesh, vertCount);
  writePlyBinaryFaces(
    { view, offset: bodyStart + vertCount * PLY_VERTEX_BYTES },
    mesh.indices,
    triCount,
  );
};

export const exportPlyBinary = (geometry: BufferGeometry): Uint8Array => {
  const { positions, indices } = readPositionsAndIndices(geometry);
  const vertCount = Math.floor(positions.length / THREE);
  const triCount = Math.floor(indices.length / THREE);
  const header = `${EffArray.join(plyHeaderLines("format binary_little_endian 1.0", vertCount, triCount), "\n")}\n`;
  const headerBytes = new TextEncoder().encode(header);
  const out = new Uint8Array(
    headerBytes.length + vertCount * PLY_VERTEX_BYTES + triCount * PLY_FACE_BYTES,
  );
  out.set(headerBytes, ZERO);
  writePlyBinaryBody(new DataView(out.buffer), headerBytes.length, {
    geometry,
    positions,
    indices,
  });
  return out;
};
