import { vec2, vec3, vec3Normalize, vec3Scale } from "@effect-three/math/math";
import {
  LAST_OFFSET,
  MIDPOINT,
  NOTHING,
  STEP,
  TRIANGLE_CORNERS,
  TWO_PI,
  VEC2_SIZE,
  WHOLE,
} from "@effect-three/numbers";

import type { BufferGeometry, Vec3 } from "#/types.ts";

import { gridIndices, gridVertices, patchGeometry, splitQuad } from "./surface.ts";
import type { SurfaceVertex } from "./surface.ts";

/** @hime5 effect-three.geometry.rounds.sphere-defaults */
const SPHERE = {
  radius: 1,
  widthSegments: 32,
  heightSegments: 16,
  phiStart: 0,
  phiLength: TWO_PI,
  thetaStart: 0,
  thetaLength: Math.PI,
};

/** @hime5 effect-three.geometry.rounds.circle-defaults */
const CIRCLE = { radius: 1, segments: 32, thetaStart: 0, thetaLength: TWO_PI };

/** @hime5 effect-three.geometry.rounds.ring-defaults */
const RING = {
  innerRadius: 0.5,
  outerRadius: 1,
  thetaSegments: 32,
  phiSegments: 1,
  thetaStart: 0,
  thetaLength: TWO_PI,
};

/** @hime5 effect-three.geometry.rounds.torus-defaults */
const TORUS = {
  radius: 1,
  tube: 0.4,
  radialSegments: 12,
  tubularSegments: 48,
  arc: TWO_PI,
  thetaStart: 0,
  thetaLength: TWO_PI,
};

const poleShift = (
  { widthSegments, heightSegments, thetaStart }: Readonly<typeof SPHERE>,
  thetaEnd: number,
  row: number,
): number => {
  if (row === NOTHING && thetaStart === NOTHING) {
    return MIDPOINT / widthSegments;
  }
  if (row === heightSegments && thetaEnd === Math.PI) {
    return -MIDPOINT / widthSegments;
  }
  return NOTHING;
};

const sphereVertex = (
  sphere: Readonly<typeof SPHERE>,
  across: number,
  down: number,
): Omit<SurfaceVertex, "uv"> => {
  const height = sphere.radius * Math.cos(sphere.thetaStart + down * sphere.thetaLength);
  const around = Math.sqrt(sphere.radius * sphere.radius - height * height);
  const phi = sphere.phiStart + across * sphere.phiLength;
  const position = vec3(-around * Math.cos(phi), height, around * Math.sin(phi));
  return { position, normal: vec3Normalize(position) };
};

const sphereIndices = (sphere: Readonly<typeof SPHERE>, thetaEnd: number): readonly number[] =>
  gridIndices(
    { rows: sphere.heightSegments, columns: sphere.widthSegments },
    ([near, far, farNext, nearNext], { row }) => {
      const indices: number[] = [];
      if (row !== NOTHING || sphere.thetaStart > NOTHING) {
        indices.push(nearNext, near, farNext);
      }
      if (row !== sphere.heightSegments - LAST_OFFSET || thetaEnd < Math.PI) {
        indices.push(near, far, farNext);
      }
      return indices;
    },
  );

export const sphereGeometry = (options: Readonly<Partial<typeof SPHERE>> = {}): BufferGeometry => {
  const asked = { ...SPHERE, ...options };
  const sphere = {
    ...asked,
    widthSegments: Math.max(TRIANGLE_CORNERS, Math.floor(asked.widthSegments)),
    heightSegments: Math.max(VEC2_SIZE, Math.floor(asked.heightSegments)),
  };
  const thetaEnd = Math.min(sphere.thetaStart + sphere.thetaLength, Math.PI);
  const grid = { rows: sphere.heightSegments, columns: sphere.widthSegments };
  const vertices = gridVertices(grid, (row, column) => {
    const across = column / grid.columns;
    const down = row / grid.rows;
    const uv = vec2(across + poleShift(sphere, thetaEnd, row), WHOLE - down);
    return { ...sphereVertex(sphere, across, down), uv };
  });
  return patchGeometry({ vertices, indices: sphereIndices(sphere, thetaEnd) });
};

const fractionOfDisk = (along: number, radius: number): number => {
  if (radius === NOTHING) {
    return MIDPOINT;
  }
  return (along / radius + STEP) * MIDPOINT;
};

const diskVertex = (distance: number, angle: number, outerRadius: number): SurfaceVertex => {
  const position = vec3(distance * Math.cos(angle), distance * Math.sin(angle), NOTHING);
  return {
    position,
    normal: vec3(NOTHING, NOTHING, WHOLE),
    uv: vec2(fractionOfDisk(position.x, outerRadius), fractionOfDisk(position.y, outerRadius)),
  };
};

export const circleGeometry = (options: Readonly<Partial<typeof CIRCLE>> = {}): BufferGeometry => {
  const { radius, segments, thetaStart, thetaLength } = { ...CIRCLE, ...options };
  const columns = Math.max(TRIANGLE_CORNERS, segments);
  const vertices: SurfaceVertex[] = [diskVertex(NOTHING, NOTHING, radius)];
  const indices: number[] = [];
  for (let step = 0; step <= columns; step += STEP) {
    vertices.push(diskVertex(radius, thetaStart + (step / columns) * thetaLength, radius));
  }
  for (let step = 1; step <= columns; step += STEP) {
    indices.push(step, step + STEP, NOTHING);
  }
  return patchGeometry({ vertices, indices });
};

export const ringGeometry = (options: Readonly<Partial<typeof RING>> = {}): BufferGeometry => {
  const ring = { ...RING, ...options };
  const grid = {
    rows: Math.max(WHOLE, ring.phiSegments),
    columns: Math.max(TRIANGLE_CORNERS, ring.thetaSegments),
  };
  const step = (ring.outerRadius - ring.innerRadius) / grid.rows;
  const vertices = gridVertices(grid, (row, column) =>
    diskVertex(
      ring.innerRadius + row * step,
      ring.thetaStart + (column / grid.columns) * ring.thetaLength,
      ring.outerRadius,
    ),
  );
  return patchGeometry({ vertices, indices: gridIndices(grid, splitQuad) });
};

const torusVertex = (
  { radius, tube }: Readonly<typeof TORUS>,
  around: number,
  across: number,
): Omit<SurfaceVertex, "uv"> => {
  const outward = vec3(Math.cos(around), Math.sin(around), NOTHING);
  const reach = radius + tube * Math.cos(across);
  const ring: Vec3 = vec3Scale(outward, reach);
  const height = tube * Math.sin(across);
  const inward = reach - radius;
  return {
    position: vec3(ring.x, ring.y, height),
    normal: vec3Normalize(vec3(outward.x * inward, outward.y * inward, height)),
  };
};

export const torusGeometry = (options: Readonly<Partial<typeof TORUS>> = {}): BufferGeometry => {
  const torus = { ...TORUS, ...options };
  const grid = {
    rows: Math.floor(torus.radialSegments),
    columns: Math.floor(torus.tubularSegments),
  };
  const vertices = gridVertices(grid, (row, column) => {
    const uv = vec2(column / grid.columns, row / grid.rows);
    const across = torus.thetaStart + uv.y * torus.thetaLength;
    return { ...torusVertex(torus, uv.x * torus.arc, across), uv };
  });
  const indices = gridIndices(grid, ([near, far, farNext, nearNext]) =>
    splitQuad([far, near, nearNext, farNext]),
  );
  return patchGeometry({ vertices, indices });
};
