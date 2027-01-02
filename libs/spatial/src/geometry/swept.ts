import { vec3, vec3Normalize } from "@effect-three/math/math";
import {
  MIDPOINT,
  NOTHING,
  STEP,
  TWICE,
  VEC2_SIZE,
  VEC3_SIZE,
  WHOLE,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Number as EffNumber, Option, Record as EffRecord } from "effect";

import type { BufferGeometry, NumericTypedArray, Vec3 } from "#/types.ts";

import { computeVertexNormals } from "./attributes.ts";
import { bufferAttribute, bufferGeometry, withBounds } from "./mesh-helpers.ts";
import { boxGeometry } from "./primitives.ts";

/** @hime5 effect-three.geometry.swept.default-segments */
const DEFAULT_SEGMENTS = 16;

/** @hime5 effect-three.geometry.swept.knot-tube */
const DEFAULT_TUBE = 0.4;

const buildGridIndices = (rows: number, cols: number): Uint32Array => {
  const stride = cols + STEP;
  const indices: number[] = [];
  for (let row = 0; row < rows; row += STEP) {
    for (let col = 0; col < cols; col += STEP) {
      const i0 = row * stride + col;
      const i1 = (row + STEP) * stride + col;
      const i2 = i1 + WHOLE;
      const i3 = i0 + WHOLE;
      indices.push(i0, i1, i3, i1, i2, i3);
    }
  }
  return new Uint32Array(indices);
};

const buildUvGridGeometry = (
  positions: readonly number[],
  uvs: readonly number[],
  dims: readonly [number, number],
): BufferGeometry => {
  const indexBuf = buildGridIndices(dims[X_OFFSET], dims[Y_OFFSET]);
  const base = bufferGeometry(
    {
      position: bufferAttribute(new Float32Array(positions), VEC3_SIZE),
      uv: bufferAttribute(new Float32Array(uvs), VEC2_SIZE),
    },
    { index: Option.some(bufferAttribute(indexBuf, WHOLE)) },
  );
  return withBounds(computeVertexNormals(base));
};

export const parametricGeometry = (
  fn: (uCoord: number, vCoord: number) => Vec3,
  slices = DEFAULT_SEGMENTS,
  stacks = DEFAULT_SEGMENTS,
): BufferGeometry => {
  const positions: number[] = [];
  const uvs: number[] = [];
  for (let row = 0; row <= stacks; row += STEP) {
    const vCoord = row / stacks;
    for (let col = 0; col <= slices; col += STEP) {
      const uCoord = col / slices;
      const pt = fn(uCoord, vCoord);
      positions.push(pt.x, pt.y, pt.zz);
      uvs.push(uCoord, vCoord);
    }
  }
  return buildUvGridGeometry(positions, uvs, [stacks, slices]);
};

const roundedVertexSample = (
  posArray: NumericTypedArray,
  vert: number,
  inner: Readonly<{ x: number; y: number; zz: number; radius: number }>,
): Readonly<{ pos: Vec3; dir: Vec3 }> => {
  const off = vert * VEC3_SIZE;
  const vx = posArray[off] ?? NOTHING;
  const vy = posArray[off + Y_OFFSET] ?? NOTHING;
  const vz = posArray[off + Z_OFFSET] ?? NOTHING;
  const cx = EffNumber.clamp(vx, { minimum: -inner.x, maximum: inner.x });
  const cy = EffNumber.clamp(vy, { minimum: -inner.y, maximum: inner.y });
  const cz = EffNumber.clamp(vz, { minimum: -inner.zz, maximum: inner.zz });
  const dir = vec3Normalize(vec3(vx - cx, vy - cy, vz - cz));
  return {
    pos: vec3(cx + dir.x * inner.radius, cy + dir.y * inner.radius, cz + dir.zz * inner.radius),
    dir,
  };
};

const writeRoundedBoxVert = (
  src: Readonly<{ posArray: NumericTypedArray; vert: number }>,
  inner: Readonly<{ x: number; y: number; zz: number; radius: number }>,
  out: Readonly<{ next: Float32Array; nextNormals: Float32Array }>,
): void => {
  const off = src.vert * VEC3_SIZE;
  const { pos, dir } = roundedVertexSample(src.posArray, src.vert, inner);
  out.next[off] = pos.x;
  out.next[off + Y_OFFSET] = pos.y;
  out.next[off + Z_OFFSET] = pos.zz;
  out.nextNormals[off] = dir.x;
  out.nextNormals[off + Y_OFFSET] = dir.y;
  out.nextNormals[off + Z_OFFSET] = dir.zz;
};

const roundBoxVertices = (
  posArray: NumericTypedArray,
  vertCount: number,
  inner: Readonly<{ x: number; y: number; zz: number; radius: number }>,
): Readonly<{ next: Float32Array; nextNormals: Float32Array }> => {
  const out = {
    next: new Float32Array(posArray.length),
    nextNormals: new Float32Array(posArray.length),
  };
  for (let vert = 0; vert < vertCount; vert += STEP) {
    writeRoundedBoxVert({ posArray, vert }, inner, out);
  }
  return out;
};

const resolveRoundedBoxSpec = (
  options: Readonly<{
    width?: number;
    height?: number;
    depth?: number;
    segments?: number;
    radius?: number;
  }>,
): Readonly<{
  width: number;
  height: number;
  depth: number;
  segCount: number;
  clampedR: number;
}> => {
  const width = options.width ?? WHOLE;
  const height = options.height ?? WHOLE;
  const depth = options.depth ?? WHOLE;
  return {
    width,
    height,
    depth,
    segCount: Math.max(VEC2_SIZE, Math.floor(options.segments ?? VEC2_SIZE) * TWICE),
    clampedR: Math.min(
      options.radius ?? DEFAULT_TUBE * MIDPOINT,
      Math.min(width, height, depth) * MIDPOINT,
    ),
  };
};

export const roundedBoxGeometry = (
  options: Readonly<{
    width?: number;
    height?: number;
    depth?: number;
    segments?: number;
    radius?: number;
  }> = {},
): BufferGeometry => {
  const { width, height, depth, segCount, clampedR } = resolveRoundedBoxSpec(options);
  const base = boxGeometry({
    width,
    height,
    depth,
    widthSegments: segCount,
    heightSegments: segCount,
    depthSegments: segCount,
  });
  const pos = EffRecord.get(base.attributes, "position");
  if (Option.isNone(pos)) {
    return base;
  }
  const { next, nextNormals } = roundBoxVertices(pos.value.array, pos.value.count, {
    x: width * MIDPOINT - clampedR,
    y: height * MIDPOINT - clampedR,
    zz: depth * MIDPOINT - clampedR,
    radius: clampedR,
  });
  return withBounds({
    ...base,
    attributes: {
      ...base.attributes,
      position: bufferAttribute(next, VEC3_SIZE),
      normal: bufferAttribute(nextNormals, VEC3_SIZE),
    },
  });
};
