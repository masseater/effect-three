import { HALF, NEG_ONE, ONE, THREE, TWO, TWO_PI, ZERO } from "@effect-three/core/numbers";
import { vec3, vec3Normalize } from "@effect-three/math/math";
import { Number as EffNumber } from "effect";

import type { BufferGeometry, GeometryGroup } from "#/types.ts";

import { buildIndexed, collectAttrStrips, emitGridTriangles } from "./mesh-helpers.ts";
import type { MeshBuffers, VertexStrip } from "./mesh-helpers.ts";

/** @hime5 effect-three.geometry.solids.default-circle-segments */
const CIRCLE_SEGMENTS = 32;

/** @hime5 effect-three.geometry.solids.default-torus-radial */
const TORUS_RADIAL = 12;

/** @hime5 effect-three.geometry.solids.default-torus-tubular */
const TORUS_TUBULAR = 48;

/** @hime5 effect-three.geometry.solids.default-tube-radius */
const TORUS_TUBE = 0.4;

/** @hime5 effect-three.geometry.solids.cap-spec */
interface CapSpec {
  readonly rad: number;
  readonly halfH: number;
  readonly segR: number;
  readonly top: boolean;
}

/** @hime5 effect-three.geometry.solids.torso-spec */
interface TorsoSpec {
  readonly radiusTop: number;
  readonly radiusBottom: number;
  readonly height: number;
  readonly segR: number;
  readonly segH: number;
}

/** @hime5 effect-three.geometry.solids.sample */
interface PointSample {
  readonly pos: readonly [number, number, number];
  readonly norm: readonly [number, number, number];
}

const capSample = (
  spec: CapSpec,
  sign: number,
  step: Readonly<{ index: number; isRim: boolean }>,
): Readonly<{ pos: readonly [number, number, number]; uv: readonly [number, number] }> => {
  if (step.isRim) {
    const theta = (step.index / spec.segR) * TWO_PI;
    return {
      pos: [spec.rad * Math.sin(theta), spec.halfH * sign, spec.rad * Math.cos(theta)],
      uv: [Math.cos(theta) * HALF + HALF, Math.sin(theta) * HALF * sign + HALF],
    };
  }
  return { pos: [ZERO, spec.halfH * sign, ZERO], uv: [HALF, HALF] };
};

const capStartIndex = (isRim: boolean): number => {
  if (isRim) {
    return ZERO;
  }
  return ONE;
};

const buildCylinderCapPart = (spec: CapSpec, sign: number, isRim: boolean): VertexStrip => {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (let index = capStartIndex(isRim); index <= spec.segR; index += ONE) {
    const sample = capSample(spec, sign, { index, isRim });
    positions.push(...sample.pos);
    normals.push(ZERO, sign, ZERO);
    uvs.push(...sample.uv);
  }
  return { positions, normals, uvs };
};

const buildCylinderCapIndices = (
  cursorStart: number,
  segR: number,
  top: boolean,
): readonly number[] => {
  const rimStart = cursorStart + segR;
  const indices: number[] = [];
  for (let step = ZERO; step < segR; step += ONE) {
    const cIdx = cursorStart + step;
    const rIdx = rimStart + step;
    if (top) {
      indices.push(rIdx, rIdx + ONE, cIdx);
    } else {
      indices.push(rIdx + ONE, rIdx, cIdx);
    }
  }
  return indices;
};

const buildCylinderCap = (
  cursorStart: number,
  spec: CapSpec,
): Readonly<{ buffers: MeshBuffers; cursor: number; count: number }> => {
  if (spec.rad <= ZERO) {
    return {
      buffers: { positions: [], normals: [], uvs: [], indices: [] },
      cursor: cursorStart,
      count: ZERO,
    };
  }
  let sign = NEG_ONE;
  if (spec.top) {
    sign = ONE;
  }
  const centers = buildCylinderCapPart(spec, sign, false);
  const rim = buildCylinderCapPart(spec, sign, true);
  const indices = buildCylinderCapIndices(cursorStart, spec.segR, spec.top);
  return {
    buffers: {
      positions: [...centers.positions, ...rim.positions],
      normals: [...centers.normals, ...rim.normals],
      uvs: [...centers.uvs, ...rim.uvs],
      indices,
    },
    cursor: cursorStart + spec.segR + spec.segR + ONE,
    count: indices.length,
  };
};

const cylinderTorsoPoint = (
  spec: TorsoSpec,
  angles: Readonly<{ vCoord: number; theta: number }>,
  slope: number,
): PointSample => {
  const rad = angles.vCoord * (spec.radiusBottom - spec.radiusTop) + spec.radiusTop;
  const norm = vec3Normalize(vec3(Math.sin(angles.theta), slope, Math.cos(angles.theta)));
  return {
    pos: [
      rad * Math.sin(angles.theta),
      -angles.vCoord * spec.height + spec.height * HALF,
      rad * Math.cos(angles.theta),
    ],
    norm: [norm.x, norm.y, norm.zz],
  };
};

const cylinderTorsoRow = (spec: TorsoSpec, row: number, slope: number): VertexStrip => {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (let col = ZERO; col <= spec.segR; col += ONE) {
    const sample = cylinderTorsoPoint(
      spec,
      { vCoord: row / spec.segH, theta: (col / spec.segR) * TWO_PI },
      slope,
    );
    positions.push(...sample.pos);
    normals.push(...sample.norm);
    uvs.push(col / spec.segR, ONE - row / spec.segH);
  }
  return { positions, normals, uvs };
};

const buildCylinderTorso = (
  spec: TorsoSpec,
): Readonly<{ buffers: MeshBuffers; cursor: number }> => {
  let slope = ZERO;
  if (spec.height !== ZERO) {
    slope = (spec.radiusBottom - spec.radiusTop) / spec.height;
  }
  const strip = collectAttrStrips(spec.segH + ONE, (row) => cylinderTorsoRow(spec, row, slope));
  return {
    buffers: { ...strip, indices: emitGridTriangles(spec.segH + ONE, spec.segR) },
    cursor: (spec.segH + ONE) * (spec.segR + ONE),
  };
};

const concatBuffers = (first: MeshBuffers, second: MeshBuffers): MeshBuffers => ({
  positions: [...first.positions, ...second.positions],
  normals: [...first.normals, ...second.normals],
  uvs: [...first.uvs, ...second.uvs],
  indices: [...first.indices, ...second.indices],
});

const capGroup = (
  start: number,
  count: number,
  materialIndex: number,
): readonly GeometryGroup[] => {
  if (count > ZERO) {
    return [{ start, count, materialIndex }];
  }
  return [];
};

const appendCylinderCaps = (
  torso: Readonly<{ buffers: MeshBuffers; cursor: number }>,
  caps: Readonly<{ radiusTop: number; radiusBottom: number; halfH: number; segR: number }>,
): Readonly<{ buffers: MeshBuffers; groups: readonly GeometryGroup[] }> => {
  const topCap = buildCylinderCap(torso.cursor, {
    rad: caps.radiusTop,
    halfH: caps.halfH,
    segR: caps.segR,
    top: true,
  });
  const withTop = concatBuffers(torso.buffers, topCap.buffers);
  const botCap = buildCylinderCap(topCap.cursor, {
    rad: caps.radiusBottom,
    halfH: caps.halfH,
    segR: caps.segR,
    top: false,
  });
  return {
    buffers: concatBuffers(withTop, botCap.buffers),
    groups: [
      { start: ZERO, count: torso.buffers.indices.length, materialIndex: ZERO },
      ...capGroup(torso.buffers.indices.length, topCap.count, ONE),
      ...capGroup(withTop.indices.length, botCap.count, TWO),
    ],
  };
};

export const cylinderGeometry = (
  options: Readonly<{
    radiusTop?: number;
    radiusBottom?: number;
    height?: number;
    radialSegments?: number;
    heightSegments?: number;
    openEnded?: boolean;
  }> = {},
): BufferGeometry => {
  const radiusTop = options.radiusTop ?? ONE;
  const radiusBottom = options.radiusBottom ?? ONE;
  const height = options.height ?? ONE;
  const segR = Math.max(THREE, Math.floor(options.radialSegments ?? CIRCLE_SEGMENTS));
  const segH = Math.max(ONE, Math.floor(options.heightSegments ?? ONE));
  const torso = buildCylinderTorso({ radiusTop, radiusBottom, height, segR, segH });
  if (options.openEnded ?? false) {
    return buildIndexed(torso.buffers, [
      { start: ZERO, count: torso.buffers.indices.length, materialIndex: ZERO },
    ]);
  }
  const capped = appendCylinderCaps(torso, { radiusTop, radiusBottom, halfH: height * HALF, segR });
  return buildIndexed(capped.buffers, capped.groups);
};

export const coneGeometry = (
  options: Readonly<{
    radius?: number;
    height?: number;
    radialSegments?: number;
    heightSegments?: number;
    openEnded?: boolean;
  }> = {},
): BufferGeometry =>
  cylinderGeometry({
    radiusTop: ZERO,
    radiusBottom: options.radius ?? ONE,
    height: options.height ?? ONE,
    radialSegments: options.radialSegments ?? CIRCLE_SEGMENTS,
    heightSegments: options.heightSegments ?? ONE,
    openEnded: options.openEnded ?? false,
  });

const torusSample = (
  radius: number,
  tube: number,
  angles: Readonly<{ phi: number; theta: number }>,
): PointSample => {
  const vx = (radius + tube * Math.cos(angles.phi)) * Math.cos(angles.theta);
  const vy = (radius + tube * Math.cos(angles.phi)) * Math.sin(angles.theta);
  const vz = tube * Math.sin(angles.phi);
  const norm = vec3Normalize(
    vec3(vx - radius * Math.cos(angles.theta), vy - radius * Math.sin(angles.theta), vz),
  );
  return { pos: [vx, vy, vz], norm: [norm.x, norm.y, norm.zz] };
};

const torusRing = (
  radius: number,
  tube: number,
  ring: Readonly<{ row: number; segR: number; segT: number }>,
): VertexStrip => {
  const phi = (ring.row / ring.segR) * TWO_PI;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (let col = ZERO; col <= ring.segT; col += ONE) {
    const sample = torusSample(radius, tube, { phi, theta: (col / ring.segT) * TWO_PI });
    positions.push(...sample.pos);
    normals.push(...sample.norm);
    uvs.push(col / ring.segT, ring.row / ring.segR);
  }
  return { positions, normals, uvs };
};

export const torusGeometry = (
  options: Readonly<{
    radius?: number;
    tube?: number;
    radialSegments?: number;
    tubularSegments?: number;
  }> = {},
): BufferGeometry => {
  const radius = options.radius ?? ONE;
  const tube = options.tube ?? TORUS_TUBE;
  const segR = Math.floor(options.radialSegments ?? TORUS_RADIAL);
  const segT = Math.floor(options.tubularSegments ?? TORUS_TUBULAR);
  const strip = collectAttrStrips(segR + ONE, (row) =>
    torusRing(radius, tube, { row, segR, segT }),
  );
  return buildIndexed({ ...strip, indices: emitGridTriangles(segR + ONE, segT) });
};

const buildCapsuleProfile = (
  radius: number,
  halfLen: number,
  segC: number,
): readonly Readonly<{ rad: number; height: number }>[] => {
  const profile: { readonly rad: number; readonly height: number }[] = [];
  for (let step = ZERO; step <= segC; step += ONE) {
    const phi = (step / segC) * (Math.PI * HALF);
    profile.push({ rad: Math.sin(phi) * radius, height: halfLen + Math.cos(phi) * radius });
  }
  for (let step = ZERO; step <= segC; step += ONE) {
    const phi = (step / segC) * (Math.PI * HALF);
    profile.push({ rad: Math.cos(phi) * radius, height: -halfLen - Math.sin(phi) * radius });
  }
  return profile;
};

const capsuleSample = (
  pt: Readonly<{ rad: number; height: number }>,
  capY: number,
  theta: number,
): PointSample => {
  const vx = -pt.rad * Math.cos(theta);
  const vz = pt.rad * Math.sin(theta);
  const norm = vec3Normalize(vec3(vx, pt.height - capY, vz));
  return { pos: [vx, pt.height, vz], norm: [norm.x, norm.y, norm.zz] };
};

const capsuleRow = (
  pt: Readonly<{ rad: number; height: number }>,
  halfLen: number,
  ring: Readonly<{ row: number; rows: number; segR: number }>,
): VertexStrip => {
  const capY = EffNumber.clamp(pt.height, { minimum: -halfLen, maximum: halfLen });
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (let col = ZERO; col <= ring.segR; col += ONE) {
    const sample = capsuleSample(pt, capY, (col / ring.segR) * TWO_PI);
    positions.push(...sample.pos);
    normals.push(...sample.norm);
    uvs.push(col / ring.segR, ONE - ring.row / (ring.rows - ONE));
  }
  return { positions, normals, uvs };
};

export const capsuleGeometry = (
  options: Readonly<{
    radius?: number;
    length?: number;
    capSegments?: number;
    radialSegments?: number;
  }> = {},
): BufferGeometry => {
  const radius = options.radius ?? ONE;
  const halfLen = (options.length ?? ONE) * HALF;
  const segC = Math.max(ONE, Math.floor(options.capSegments ?? THREE));
  const segR = Math.max(THREE, Math.floor(options.radialSegments ?? CIRCLE_SEGMENTS));
  const profile = buildCapsuleProfile(radius, halfLen, segC);
  const strip = collectAttrStrips(profile.length, (row) =>
    capsuleRow(profile[row] ?? { rad: ZERO, height: ZERO }, halfLen, {
      row,
      rows: profile.length,
      segR,
    }),
  );
  return buildIndexed({
    ...strip,
    indices: emitGridTriangles(profile.length, segR),
  });
};
