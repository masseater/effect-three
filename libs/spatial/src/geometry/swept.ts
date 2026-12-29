import { HALF, ONE, THREE, TWO, TWO_PI, ZERO } from "@effect-three/core/numbers";
import { curveFrenetFrames } from "@effect-three/math/curves";
import { vec3, vec3Add, vec3Normalize, vec3Scale } from "@effect-three/math/math";
import { Number as EffNumber, Option, Record as EffRecord } from "effect";

import type { BufferGeometry, NumericTypedArray, Vec3 } from "#/types.ts";

import { computeVertexNormals } from "./attributes.ts";
import { bufferAttribute, bufferGeometry, collectAttrStrips, withBounds } from "./mesh-helpers.ts";
import type { VertexStrip } from "./mesh-helpers.ts";
import { boxGeometry } from "./primitives.ts";

/** @hime5 effect-three.geometry.swept.default-segments */
const DEFAULT_SEGMENTS = 16;

/** @hime5 effect-three.geometry.swept.knot-p */
const DEFAULT_P = 2;

/** @hime5 effect-three.geometry.swept.knot-q */
const DEFAULT_Q = 3;

/** @hime5 effect-three.geometry.swept.knot-tube */
const DEFAULT_TUBE = 0.4;

/** @hime5 effect-three.geometry.swept.knot-tubular */
const DEFAULT_TUBULAR = 64;

/** @hime5 effect-three.geometry.swept.knot-radial */
const DEFAULT_RADIAL = 8;

const buildGridIndices = (rows: number, cols: number): Uint32Array => {
  const stride = cols + ONE;
  const indices: number[] = [];
  for (let row = ZERO; row < rows; row += ONE) {
    for (let col = ZERO; col < cols; col += ONE) {
      const i0 = row * stride + col;
      const i1 = (row + ONE) * stride + col;
      const i2 = i1 + ONE;
      const i3 = i0 + ONE;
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
  const indexBuf = buildGridIndices(dims[ZERO], dims[ONE]);
  const base = bufferGeometry(
    {
      position: bufferAttribute(new Float32Array(positions), THREE),
      uv: bufferAttribute(new Float32Array(uvs), TWO),
    },
    { index: Option.some(bufferAttribute(indexBuf, ONE)) },
  );
  return withBounds(computeVertexNormals(base));
};

const lathePoint = (
  pt: Readonly<{ x: number; y: number }>,
  trig: Readonly<{ sinP: number; cosP: number }>,
): readonly [number, number, number] => [pt.x * trig.sinP, pt.y, pt.x * trig.cosP];

const buildLatheCol = (
  points: readonly Readonly<{ x: number; y: number }>[],
  col: number,
  segCount: number,
): Readonly<{ positions: readonly number[]; uvs: readonly number[] }> => {
  const phi = (col / segCount) * TWO_PI;
  const trig = { sinP: Math.sin(phi), cosP: Math.cos(phi) };
  const lastPt = Math.max(ONE, points.length - ONE);
  const positions: number[] = [];
  const uvs: number[] = [];
  for (let row = ZERO; row < points.length; row += ONE) {
    positions.push(...lathePoint(points[row] ?? { x: ZERO, y: ZERO }, trig));
    uvs.push(col / segCount, row / lastPt);
  }
  return { positions, uvs };
};

export const latheGeometry = (
  points: readonly Readonly<{ x: number; y: number }>[],
  segments = DEFAULT_SEGMENTS,
): BufferGeometry => {
  const segCount = Math.max(THREE, Math.floor(segments));
  const positions: number[] = [];
  const uvs: number[] = [];
  for (let col = ZERO; col <= segCount; col += ONE) {
    const slice = buildLatheCol(points, col, segCount);
    positions.push(...slice.positions);
    uvs.push(...slice.uvs);
  }
  return buildUvGridGeometry(positions, uvs, [segCount, Math.max(ZERO, points.length - ONE)]);
};

/** @hime5 effect-three.geometry.swept.tube-params */
interface TubeParams {
  readonly tubularCount: number;
  readonly radialCount: number;
  readonly tubeRadius: number;
}

const tubeRingDir = (
  ring: Readonly<{ normal: Vec3; binormal: Vec3 }>,
  col: number,
  radialCount: number,
): Vec3 => {
  const angle = (col / radialCount) * TWO_PI;
  return vec3Add(
    vec3Scale(ring.normal, -Math.cos(angle)),
    vec3Scale(ring.binormal, Math.sin(angle)),
  );
};

const buildTubeRing = (
  ring: Readonly<{ center: Vec3; normal: Vec3; binormal: Vec3; row: number }> & TubeParams,
): VertexStrip => {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (let col = ZERO; col <= ring.radialCount; col += ONE) {
    const dir = tubeRingDir(ring, col, ring.radialCount);
    const pt = vec3Add(ring.center, vec3Scale(dir, ring.tubeRadius));
    positions.push(pt.x, pt.y, pt.zz);
    normals.push(dir.x, dir.y, dir.zz);
    uvs.push(ring.row / ring.tubularCount, col / ring.radialCount);
  }
  return { positions, normals, uvs };
};

const tubeRingData = (
  sample: (param: number) => Vec3,
  frames: ReturnType<typeof curveFrenetFrames>,
  options: TubeParams,
): VertexStrip =>
  collectAttrStrips(options.tubularCount + ONE, (row) =>
    buildTubeRing({
      center: sample(row / options.tubularCount),
      normal: frames.normals[row] ?? vec3(ONE, ZERO, ZERO),
      binormal: frames.binormals[row] ?? vec3(ZERO, ZERO, ONE),
      row,
      ...options,
    }),
  );

export const tubeGeometry = (
  sample: (param: number) => Vec3,
  options: Readonly<{
    tubularSegments?: number;
    radius?: number;
    radialSegments?: number;
    closed?: boolean;
  }> = {},
): BufferGeometry => {
  const tubularSegments = options.tubularSegments ?? DEFAULT_SEGMENTS;
  const radialSegments = options.radialSegments ?? DEFAULT_RADIAL;
  const frames = curveFrenetFrames(sample, tubularSegments, options.closed ?? false);
  const rings = tubeRingData(sample, frames, {
    tubularCount: tubularSegments,
    radialCount: radialSegments,
    tubeRadius: options.radius ?? ONE,
  });
  const indexAttr = bufferAttribute(buildGridIndices(tubularSegments, radialSegments), ONE);
  const base = bufferGeometry(
    {
      position: bufferAttribute(new Float32Array(rings.positions), THREE),
      normal: bufferAttribute(new Float32Array(rings.normals), THREE),
      uv: bufferAttribute(new Float32Array(rings.uvs), TWO),
    },
    { index: Option.some(indexAttr) },
  );
  return withBounds(base);
};

export const torusKnotGeometry = (
  options: Readonly<{
    radius?: number;
    tube?: number;
    tubularSegments?: number;
    radialSegments?: number;
    windP?: number;
    windQ?: number;
  }> = {},
): BufferGeometry => {
  const radius = options.radius ?? ONE;
  const tube = options.tube ?? DEFAULT_TUBE;
  const tubularSegments = options.tubularSegments ?? DEFAULT_TUBULAR;
  const radialSegments = options.radialSegments ?? DEFAULT_RADIAL;
  const windP = options.windP ?? DEFAULT_P;
  const windQ = options.windQ ?? DEFAULT_Q;
  return tubeGeometry(
    (param) => {
      const angle = param * windP * TWO_PI;
      const qOverP = (windQ / windP) * angle;
      const scale = radius * (TWO + Math.cos(qOverP)) * HALF;
      return vec3(
        scale * Math.cos(angle),
        scale * Math.sin(angle),
        radius * Math.sin(qOverP) * HALF,
      );
    },
    { tubularSegments, radius: tube, radialSegments, closed: true },
  );
};

export const parametricGeometry = (
  fn: (uCoord: number, vCoord: number) => Vec3,
  slices = DEFAULT_SEGMENTS,
  stacks = DEFAULT_SEGMENTS,
): BufferGeometry => {
  const positions: number[] = [];
  const uvs: number[] = [];
  for (let row = ZERO; row <= stacks; row += ONE) {
    const vCoord = row / stacks;
    for (let col = ZERO; col <= slices; col += ONE) {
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
  const off = vert * THREE;
  const vx = posArray[off] ?? ZERO;
  const vy = posArray[off + ONE] ?? ZERO;
  const vz = posArray[off + TWO] ?? ZERO;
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
  const off = src.vert * THREE;
  const { pos, dir } = roundedVertexSample(src.posArray, src.vert, inner);
  out.next[off] = pos.x;
  out.next[off + ONE] = pos.y;
  out.next[off + TWO] = pos.zz;
  out.nextNormals[off] = dir.x;
  out.nextNormals[off + ONE] = dir.y;
  out.nextNormals[off + TWO] = dir.zz;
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
  for (let vert = ZERO; vert < vertCount; vert += ONE) {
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
  const width = options.width ?? ONE;
  const height = options.height ?? ONE;
  const depth = options.depth ?? ONE;
  return {
    width,
    height,
    depth,
    segCount: Math.max(TWO, Math.floor(options.segments ?? TWO) * TWO),
    clampedR: Math.min(
      options.radius ?? DEFAULT_TUBE * HALF,
      Math.min(width, height, depth) * HALF,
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
    x: width * HALF - clampedR,
    y: height * HALF - clampedR,
    zz: depth * HALF - clampedR,
    radius: clampedR,
  });
  return withBounds({
    ...base,
    attributes: {
      ...base.attributes,
      position: bufferAttribute(next, THREE),
      normal: bufferAttribute(nextNormals, THREE),
    },
  });
};
