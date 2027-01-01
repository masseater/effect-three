import { HALF, NEG_ONE, ONE, THREE, TWO, TWO_PI, ZERO } from "@effect-three/core/numbers";
import { vec3, vec3Normalize } from "@effect-three/math/math";

import type { AxisKey, BufferGeometry, GeometryGroup } from "#/types.ts";

import {
  buildIndexed,
  buildIndexedGeometry,
  collectAttrStrips,
  emitGridTriangles,
} from "./mesh-helpers.ts";
import type { MeshBuffers, VertexStrip } from "./mesh-helpers.ts";

/** @hime5 effect-three.geometry.primitives.default-circle-segments */
const CIRCLE_SEGMENTS = 32;

/** @hime5 effect-three.geometry.primitives.default-sphere-height-segments */
const SPHERE_HEIGHT_SEGMENTS = 16;

/** @hime5 effect-three.geometry.primitives.default-ring-inner */
const RING_INNER = 0.5;

/** @hime5 effect-three.geometry.primitives.default-ring-segments */
const RING_THETA_SEGMENTS = 32;

/** @hime5 effect-three.geometry.primitives.box-plane-spec */
interface BoxPlaneSpec {
  readonly axisU: AxisKey;
  readonly axisV: AxisKey;
  readonly axisW: AxisKey;
  readonly udir: number;
  readonly vdir: number;
  readonly planeW: number;
  readonly planeH: number;
  readonly planeD: number;
  readonly gridX: number;
  readonly gridY: number;
}

const buildPlaneGrid = (
  size: Readonly<{ width: number; height: number }>,
  grid: Readonly<{ gridX: number; gridY: number }>,
): MeshBuffers => {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (let row = ZERO; row <= grid.gridY; row += ONE) {
    const py = row * (size.height / grid.gridY) - size.height * HALF;
    for (let col = ZERO; col <= grid.gridX; col += ONE) {
      positions.push(col * (size.width / grid.gridX) - size.width * HALF, -py, ZERO);
      normals.push(ZERO, ZERO, ONE);
      uvs.push(col / grid.gridX, ONE - row / grid.gridY);
    }
  }
  return { positions, normals, uvs, indices: emitGridTriangles(grid.gridY + ONE, grid.gridX) };
};

export const planeGeometry = (
  options: Readonly<{
    width?: number;
    height?: number;
    widthSegments?: number;
    heightSegments?: number;
  }> = {},
): BufferGeometry =>
  buildIndexed(
    buildPlaneGrid(
      { width: options.width ?? ONE, height: options.height ?? ONE },
      {
        gridX: Math.floor(options.widthSegments ?? ONE),
        gridY: Math.floor(options.heightSegments ?? ONE),
      },
    ),
  );

const setAxis = (
  target: Readonly<{ x: number; y: number; zz: number }>,
  axis: AxisKey,
  value: number,
): Readonly<{ x: number; y: number; zz: number }> => {
  if (axis === "x") {
    return { ...target, x: value };
  }
  if (axis === "y") {
    return { ...target, y: value };
  }
  return { ...target, zz: value };
};

const boxPlanePoint = (
  spec: BoxPlaneSpec,
  row: number,
  col: number,
): Readonly<{ x: number; y: number; zz: number }> => {
  const px = (col * (spec.planeW / spec.gridX) - spec.planeW * HALF) * spec.udir;
  const py = (row * (spec.planeH / spec.gridY) - spec.planeH * HALF) * spec.vdir;
  const pt0 = setAxis({ x: ZERO, y: ZERO, zz: ZERO }, spec.axisU, px);
  return setAxis(setAxis(pt0, spec.axisV, py), spec.axisW, spec.planeD * HALF);
};

const boxPlaneNormal = (spec: BoxPlaneSpec): Readonly<{ x: number; y: number; zz: number }> => {
  let normSign = NEG_ONE;
  if (spec.planeD > ZERO) {
    normSign = ONE;
  }
  return setAxis({ x: ZERO, y: ZERO, zz: ZERO }, spec.axisW, normSign);
};

const boxPlaneRow = (
  spec: BoxPlaneSpec,
  row: number,
  baseNorm: Readonly<{ x: number; y: number; zz: number }>,
): VertexStrip =>
  collectAttrStrips(spec.gridX + ONE, (col) => {
    const pt = boxPlanePoint(spec, row, col);
    return {
      positions: [pt.x, pt.y, pt.zz],
      normals: [baseNorm.x, baseNorm.y, baseNorm.zz],
      uvs: [col / spec.gridX, ONE - row / spec.gridY],
    };
  });

const buildBoxPlane = (
  spec: BoxPlaneSpec,
  vertexOffset: number,
): Readonly<{ buffers: MeshBuffers; count: number }> => {
  const baseNorm = boxPlaneNormal(spec);
  const strip = collectAttrStrips(spec.gridY + ONE, (row) => boxPlaneRow(spec, row, baseNorm));
  const indices = emitGridTriangles(spec.gridY + ONE, spec.gridX, vertexOffset);
  return { buffers: { ...strip, indices }, count: (spec.gridY + ONE) * (spec.gridX + ONE) };
};

const boxPlanePair = (
  axes: Readonly<{ axisU: AxisKey; axisV: AxisKey; axisW: AxisKey }>,
  dims: Readonly<{ planeW: number; planeH: number; planeD: number; gridX: number; gridY: number }>,
  dirs: Readonly<{ uPos: number; uNeg: number; vPos: number; vNeg: number }>,
): readonly [BoxPlaneSpec, BoxPlaneSpec] => [
  { ...axes, ...dims, udir: dirs.uPos, vdir: dirs.vPos },
  { ...axes, ...dims, planeD: -dims.planeD, udir: dirs.uNeg, vdir: dirs.vNeg },
];

const boxFaceSpecs = (
  size: Readonly<{ width: number; height: number; depth: number }>,
  segs: Readonly<{ segW: number; segH: number; segD: number }>,
): readonly BoxPlaneSpec[] => {
  const { width, height, depth } = size;
  const { segW, segH, segD } = segs;
  return [
    ...boxPlanePair(
      { axisU: "zz", axisV: "y", axisW: "x" },
      { planeW: depth, planeH: height, planeD: width, gridX: segD, gridY: segH },
      { uPos: NEG_ONE, uNeg: ONE, vPos: NEG_ONE, vNeg: NEG_ONE },
    ),
    ...boxPlanePair(
      { axisU: "x", axisV: "zz", axisW: "y" },
      { planeW: width, planeH: depth, planeD: height, gridX: segW, gridY: segD },
      { uPos: ONE, uNeg: ONE, vPos: ONE, vNeg: NEG_ONE },
    ),
    ...boxPlanePair(
      { axisU: "x", axisV: "y", axisW: "zz" },
      { planeW: width, planeH: height, planeD: depth, gridX: segW, gridY: segH },
      { uPos: ONE, uNeg: NEG_ONE, vPos: NEG_ONE, vNeg: NEG_ONE },
    ),
  ];
};

const mergeBoxFace = (acc: MeshBuffers, face: MeshBuffers): MeshBuffers => ({
  positions: [...acc.positions, ...face.positions],
  normals: [...acc.normals, ...face.normals],
  uvs: [...acc.uvs, ...face.uvs],
  indices: [...acc.indices, ...face.indices],
});

const collectBoxFaces = (
  specs: readonly BoxPlaneSpec[],
): Readonly<{ buffers: MeshBuffers; groups: readonly GeometryGroup[] }> => {
  const groups: GeometryGroup[] = [];
  let acc: MeshBuffers = { positions: [], normals: [], uvs: [], indices: [] };
  let offset = ZERO;
  for (const spec of specs) {
    const face = buildBoxPlane(spec, offset);
    groups.push({
      start: acc.indices.length,
      count: face.buffers.indices.length,
      materialIndex: groups.length,
    });
    acc = mergeBoxFace(acc, face.buffers);
    offset += face.count;
  }
  return { buffers: acc, groups };
};

export const boxGeometry = (
  options: Readonly<{
    width?: number;
    height?: number;
    depth?: number;
    widthSegments?: number;
    heightSegments?: number;
    depthSegments?: number;
  }> = {},
): BufferGeometry => {
  const specs = boxFaceSpecs(
    { width: options.width ?? ONE, height: options.height ?? ONE, depth: options.depth ?? ONE },
    {
      segW: Math.floor(options.widthSegments ?? ONE),
      segH: Math.floor(options.heightSegments ?? ONE),
      segD: Math.floor(options.depthSegments ?? ONE),
    },
  );
  const { buffers, groups } = collectBoxFaces(specs);
  return buildIndexed(buffers, groups);
};

/** @hime5 effect-three.geometry.sphere-segments */
interface SphereSegments {
  readonly segW: number;
  readonly segH: number;
}

const sphereCellIndices = (row: number, col: number, segs: SphereSegments): readonly number[] => {
  const stride = segs.segW + ONE;
  const i0 = row * stride + col + ONE;
  const i1 = row * stride + col;
  const i2 = (row + ONE) * stride + col;
  const i3 = (row + ONE) * stride + col + ONE;
  if (row === ZERO) {
    return [i1, i2, i3];
  }
  if (row === segs.segH - ONE) {
    return [i0, i1, i3];
  }
  return [i0, i1, i3, i1, i2, i3];
};

const sphereIndices = (segW: number, segH: number): readonly number[] => {
  const indices: number[] = [];
  for (let row = ZERO; row < segH; row += ONE) {
    for (let col = ZERO; col < segW; col += ONE) {
      indices.push(...sphereCellIndices(row, col, { segW, segH }));
    }
  }
  return indices;
};

const spherePoint = (
  radius: number,
  uCoord: number,
  vCoord: number,
): Readonly<{ vx: number; vy: number; vz: number }> => ({
  vx: -radius * Math.cos(uCoord * TWO_PI) * Math.sin(vCoord * Math.PI),
  vy: radius * Math.cos(vCoord * Math.PI),
  vz: radius * Math.sin(uCoord * TWO_PI) * Math.sin(vCoord * Math.PI),
});

const sphereSample = (
  radius: number,
  uCoord: number,
  vCoord: number,
): Readonly<{
  pos: readonly [number, number, number];
  norm: readonly [number, number, number];
}> => {
  const { vx, vy, vz } = spherePoint(radius, uCoord, vCoord);
  const norm = vec3Normalize(vec3(vx, vy, vz));
  return { pos: [vx, vy, vz], norm: [norm.x, norm.y, norm.zz] };
};

const poleShift = (row: number, { segW, segH }: SphereSegments): number => {
  if (row === ZERO) {
    return HALF / segW;
  }
  if (row === segH) {
    return -HALF / segW;
  }
  return ZERO;
};

const sphereRow = (radius: number, row: number, segs: SphereSegments): VertexStrip =>
  collectAttrStrips(segs.segW + ONE, (col) => {
    const sample = sphereSample(radius, col / segs.segW, row / segs.segH);
    return {
      positions: sample.pos,
      normals: sample.norm,
      uvs: [col / segs.segW + poleShift(row, segs), ONE - row / segs.segH],
    };
  });

export const sphereGeometry = (
  radius = ONE,
  widthSegments = CIRCLE_SEGMENTS,
  heightSegments = SPHERE_HEIGHT_SEGMENTS,
): BufferGeometry => {
  const segW = Math.max(THREE, Math.floor(widthSegments));
  const segH = Math.max(TWO, Math.floor(heightSegments));
  const strip = collectAttrStrips(segH + ONE, (row) => sphereRow(radius, row, { segW, segH }));
  return buildIndexed({ ...strip, indices: sphereIndices(segW, segH) });
};

const safeDivisor = (value: number): number => {
  if (value === ZERO) {
    return ONE;
  }
  return value;
};

const diskRingPoint = (
  rad: number,
  safeScale: number,
  theta: number,
): Readonly<{ pos: readonly [number, number, number]; uv: readonly [number, number] }> => {
  const vx = rad * Math.cos(theta);
  const vy = rad * Math.sin(theta);
  return {
    pos: [vx, vy, ZERO],
    uv: [(vx / safeScale + ONE) * HALF, (vy / safeScale + ONE) * HALF],
  };
};

const buildDiskRing = (
  rad: number,
  safeScale: number,
  segments: number,
): Readonly<{
  positions: readonly number[];
  normals: readonly number[];
  uvs: readonly number[];
}> => {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (let step = ZERO; step <= segments; step += ONE) {
    const sample = diskRingPoint(rad, safeScale, (step / segments) * TWO_PI);
    positions.push(...sample.pos);
    normals.push(ZERO, ZERO, ONE);
    uvs.push(...sample.uv);
  }
  return { positions, normals, uvs };
};

export const circleGeometry = (radius = ONE, segments = CIRCLE_SEGMENTS): BufferGeometry => {
  const count = Math.max(THREE, Math.floor(segments));
  const rim = buildDiskRing(radius, safeDivisor(radius), count);
  const indices: number[] = [];
  for (let step = ONE; step <= count; step += ONE) {
    indices.push(step, step + ONE, ZERO);
  }
  return buildIndexed({
    positions: [ZERO, ZERO, ZERO, ...rim.positions],
    normals: [ZERO, ZERO, ONE, ...rim.normals],
    uvs: [HALF, HALF, ...rim.uvs],
    indices,
  });
};

export const ringGeometry = (
  innerRadius = RING_INNER,
  outerRadius = ONE,
  thetaSegments = RING_THETA_SEGMENTS,
): BufferGeometry => {
  const segT = Math.max(THREE, Math.floor(thetaSegments));
  const safeOuter = safeDivisor(outerRadius);
  const inner = buildDiskRing(innerRadius, safeOuter, segT);
  const outer = buildDiskRing(outerRadius, safeOuter, segT);
  return buildIndexed({
    positions: [...inner.positions, ...outer.positions],
    normals: [...inner.normals, ...outer.normals],
    uvs: [...inner.uvs, ...outer.uvs],
    indices: emitGridTriangles(TWO, segT),
  });
};

export const spriteGeometry = (): BufferGeometry =>
  buildIndexedGeometry({
    positions: [-HALF, -HALF, ZERO, HALF, -HALF, ZERO, HALF, HALF, ZERO, -HALF, HALF, ZERO],
    uvs: [ZERO, ZERO, ONE, ZERO, ONE, ONE, ZERO, ONE],
    indices: [ZERO, ONE, TWO, ZERO, TWO, THREE],
  });
