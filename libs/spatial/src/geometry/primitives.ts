import { MIDPOINT, NOTHING, STEP, WHOLE } from "@effect-three/numbers";

import type { BufferGeometry, GeometryGroup } from "#/types.ts";

import type { AxisKey } from "./contract.ts";
import {
  buildIndexed,
  buildIndexedGeometry,
  collectAttrStrips,
  emitGridTriangles,
} from "./mesh-helpers.ts";
import type { MeshBuffers, VertexStrip } from "./mesh-helpers.ts";

/** @hime5 effect-three.geometry.primitives.corner-table */
const CORNER = { n0: 0, n1: 1, n2: 2, n3: 3 } as const;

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
  for (let row = 0; row <= grid.gridY; row += STEP) {
    const py = row * (size.height / grid.gridY) - size.height * MIDPOINT;
    for (let col = 0; col <= grid.gridX; col += STEP) {
      positions.push(col * (size.width / grid.gridX) - size.width * MIDPOINT, -py, NOTHING);
      normals.push(NOTHING, NOTHING, WHOLE);
      uvs.push(col / grid.gridX, WHOLE - row / grid.gridY);
    }
  }
  return { positions, normals, uvs, indices: emitGridTriangles(grid.gridY + WHOLE, grid.gridX) };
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
      { width: options.width ?? WHOLE, height: options.height ?? WHOLE },
      {
        gridX: Math.floor(options.widthSegments ?? WHOLE),
        gridY: Math.floor(options.heightSegments ?? WHOLE),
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
  const px = (col * (spec.planeW / spec.gridX) - spec.planeW * MIDPOINT) * spec.udir;
  const py = (row * (spec.planeH / spec.gridY) - spec.planeH * MIDPOINT) * spec.vdir;
  const pt0 = setAxis({ x: 0, y: 0, zz: 0 }, spec.axisU, px);
  return setAxis(setAxis(pt0, spec.axisV, py), spec.axisW, spec.planeD * MIDPOINT);
};

const boxPlaneNormal = (spec: BoxPlaneSpec): Readonly<{ x: number; y: number; zz: number }> => {
  let normSign = -1;
  if (spec.planeD > NOTHING) {
    normSign = WHOLE;
  }
  return setAxis({ x: 0, y: 0, zz: 0 }, spec.axisW, normSign);
};

const boxPlaneRow = (
  spec: BoxPlaneSpec,
  row: number,
  baseNorm: Readonly<{ x: number; y: number; zz: number }>,
): VertexStrip =>
  collectAttrStrips(spec.gridX + WHOLE, (col) => {
    const pt = boxPlanePoint(spec, row, col);
    return {
      positions: [pt.x, pt.y, pt.zz],
      normals: [baseNorm.x, baseNorm.y, baseNorm.zz],
      uvs: [col / spec.gridX, WHOLE - row / spec.gridY],
    };
  });

const buildBoxPlane = (
  spec: BoxPlaneSpec,
  vertexOffset: number,
): Readonly<{ buffers: MeshBuffers; count: number }> => {
  const baseNorm = boxPlaneNormal(spec);
  const strip = collectAttrStrips(spec.gridY + WHOLE, (row) => boxPlaneRow(spec, row, baseNorm));
  const indices = emitGridTriangles(spec.gridY + WHOLE, spec.gridX, vertexOffset);
  return { buffers: { ...strip, indices }, count: (spec.gridY + WHOLE) * (spec.gridX + WHOLE) };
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
      { uPos: -1, uNeg: 1, vPos: -1, vNeg: -1 },
    ),
    ...boxPlanePair(
      { axisU: "x", axisV: "zz", axisW: "y" },
      { planeW: width, planeH: depth, planeD: height, gridX: segW, gridY: segD },
      { uPos: 1, uNeg: 1, vPos: 1, vNeg: -1 },
    ),
    ...boxPlanePair(
      { axisU: "x", axisV: "y", axisW: "zz" },
      { planeW: width, planeH: height, planeD: depth, gridX: segW, gridY: segH },
      { uPos: 1, uNeg: -1, vPos: -1, vNeg: -1 },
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
  let offset = 0;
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
    {
      width: options.width ?? WHOLE,
      height: options.height ?? WHOLE,
      depth: options.depth ?? WHOLE,
    },
    {
      segW: Math.floor(options.widthSegments ?? WHOLE),
      segH: Math.floor(options.heightSegments ?? WHOLE),
      segD: Math.floor(options.depthSegments ?? WHOLE),
    },
  );
  const { buffers, groups } = collectBoxFaces(specs);
  return buildIndexed(buffers, groups);
};

export const spriteGeometry = (): BufferGeometry =>
  buildIndexedGeometry({
    positions: [
      -MIDPOINT,
      -MIDPOINT,
      NOTHING,
      MIDPOINT,
      -MIDPOINT,
      NOTHING,
      MIDPOINT,
      MIDPOINT,
      NOTHING,
      -MIDPOINT,
      MIDPOINT,
      NOTHING,
    ],
    uvs: [NOTHING, NOTHING, WHOLE, NOTHING, WHOLE, WHOLE, NOTHING, WHOLE],
    indices: [CORNER.n0, CORNER.n1, CORNER.n2, CORNER.n0, CORNER.n2, CORNER.n3],
  });
