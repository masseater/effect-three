import { HALF, NEG_ONE, ONE, THREE, TWO, TWO_PI, ZERO } from "@effect-three/core/numbers";
import { clamp, vec2, vec3, vec3Normalize } from "@effect-three/math/math";
import { Array as EffArray } from "effect";

import type { BufferGeometry, GeometryGroup } from "#/types.ts";

import { gridIndices, gridVertices, patchGeometry, shiftIndices, splitQuad } from "./surface.ts";
import type { SurfacePatch, SurfaceVertex } from "./surface.ts";

/** @hime5 effect-three.geometry.solids.cylinder-defaults */
const CYLINDER = {
  radiusTop: 1,
  radiusBottom: 1,
  height: 1,
  radialSegments: 32,
  heightSegments: 1,
  openEnded: false,
  thetaStart: 0,
  thetaLength: TWO_PI,
};

/** @hime5 effect-three.geometry.solids.capsule-defaults */
const CAPSULE = {
  radius: 1,
  height: 1,
  capSegments: 4,
  radialSegments: 8,
  heightSegments: 1,
};

/** @hime5 effect-three.geometry.solids.profile-point */
interface ProfilePoint {
  readonly reach: number;
  readonly height: number;
  readonly rise: number;
  readonly travelled: number;
}

const torsoSlope = ({ height, radiusBottom, radiusTop }: Readonly<typeof CYLINDER>): number => {
  if (height === ZERO) {
    return ZERO;
  }
  return (radiusBottom - radiusTop) / height;
};

const torsoVertices = (cylinder: Readonly<typeof CYLINDER>): readonly SurfaceVertex[] => {
  const { height, heightSegments, radialSegments, radiusBottom, radiusTop } = cylinder;
  const slope = torsoSlope(cylinder);
  return gridVertices({ rows: heightSegments, columns: radialSegments }, (row, column) => {
    const down = row / heightSegments;
    const across = column / radialSegments;
    const angle = across * cylinder.thetaLength + cylinder.thetaStart;
    const reach = down * (radiusBottom - radiusTop) + radiusTop;
    return {
      position: vec3(
        reach * Math.sin(angle),
        height * HALF - down * height,
        reach * Math.cos(angle),
      ),
      normal: vec3Normalize(vec3(Math.sin(angle), slope, Math.cos(angle))),
      uv: vec2(across, ONE - down),
    };
  });
};

const torsoCell = (
  cylinder: Readonly<typeof CYLINDER>,
  row: number,
  column: number,
): readonly number[] => {
  const near = row * (cylinder.radialSegments + ONE) + column;
  const far = near + cylinder.radialSegments + ONE;
  const indices: number[] = [];
  if (cylinder.radiusTop > ZERO || row !== ZERO) {
    indices.push(near, far, near + ONE);
  }
  if (cylinder.radiusBottom > ZERO || row !== cylinder.heightSegments - ONE) {
    indices.push(far, far + ONE, near + ONE);
  }
  return indices;
};

const torsoPatch = (cylinder: Readonly<typeof CYLINDER>): SurfacePatch => {
  const indices: number[] = [];
  for (let column = ZERO; column < cylinder.radialSegments; column += ONE) {
    for (let row = ZERO; row < cylinder.heightSegments; row += ONE) {
      indices.push(...torsoCell(cylinder, row, column));
    }
  }
  return { vertices: torsoVertices(cylinder), indices };
};

const capVertices = (
  cylinder: Readonly<typeof CYLINDER>,
  reach: number,
  side: number,
): readonly SurfaceVertex[] => {
  const height = cylinder.height * HALF * side;
  const normal = vec3(ZERO, side, ZERO);
  const center = { position: vec3(ZERO, height, ZERO), normal, uv: vec2(HALF, HALF) };
  const rim = EffArray.makeBy(cylinder.radialSegments + ONE, (step) => {
    const angle = (step / cylinder.radialSegments) * cylinder.thetaLength + cylinder.thetaStart;
    return {
      position: vec3(reach * Math.sin(angle), height, reach * Math.cos(angle)),
      normal,
      uv: vec2(Math.cos(angle) * HALF + HALF, Math.sin(angle) * HALF * side + HALF),
    };
  });
  return [...EffArray.replicate(center, cylinder.radialSegments), ...rim];
};

const capPatch = (
  cylinder: Readonly<typeof CYLINDER>,
  reach: number,
  side: number,
): SurfacePatch => {
  const indices: number[] = [];
  for (let center = ZERO; center < cylinder.radialSegments; center += ONE) {
    const rim = cylinder.radialSegments + center;
    if (side > ZERO) {
      indices.push(rim, rim + ONE, center);
    } else {
      indices.push(rim + ONE, rim, center);
    }
  }
  return { vertices: capVertices(cylinder, reach, side), indices };
};

const cylinderPatches = (
  cylinder: Readonly<typeof CYLINDER>,
): readonly Readonly<{ patch: SurfacePatch; materialIndex: number }>[] => {
  const patches = [{ patch: torsoPatch(cylinder), materialIndex: ZERO }];
  if (!cylinder.openEnded && cylinder.radiusTop > ZERO) {
    patches.push({ patch: capPatch(cylinder, cylinder.radiusTop, ONE), materialIndex: ONE });
  }
  if (!cylinder.openEnded && cylinder.radiusBottom > ZERO) {
    patches.push({ patch: capPatch(cylinder, cylinder.radiusBottom, NEG_ONE), materialIndex: TWO });
  }
  return patches;
};

export const cylinderGeometry = (
  options: Readonly<Partial<typeof CYLINDER>> = {},
): BufferGeometry => {
  const asked = { ...CYLINDER, ...options };
  const cylinder = {
    ...asked,
    radialSegments: Math.floor(asked.radialSegments),
    heightSegments: Math.floor(asked.heightSegments),
  };
  const vertices: SurfaceVertex[] = [];
  const indices: number[] = [];
  const groups: GeometryGroup[] = [];
  for (const { patch, materialIndex } of cylinderPatches(cylinder)) {
    groups.push({ start: indices.length, count: patch.indices.length, materialIndex });
    indices.push(...shiftIndices(patch.indices, vertices.length));
    vertices.push(...patch.vertices);
  }
  return patchGeometry({ vertices, indices }, groups);
};

export const coneGeometry = ({
  radius = ONE,
  ...options
}: Readonly<
  Partial<{ radius: number } & Omit<typeof CYLINDER, "radiusTop" | "radiusBottom">>
> = {}): BufferGeometry => cylinderGeometry({ ...options, radiusTop: ZERO, radiusBottom: radius });

const lowerCapPoint = (
  { radius, height }: Readonly<typeof CAPSULE>,
  progress: number,
): ProfilePoint => {
  const angle = progress * Math.PI * HALF;
  const rise = -radius * Math.cos(angle);
  return {
    reach: radius * Math.sin(angle),
    height: rise - height * HALF,
    rise,
    travelled: angle * radius,
  };
};

const upperCapPoint = (capsule: Readonly<typeof CAPSULE>, progress: number): ProfilePoint => {
  const mirrored = lowerCapPoint(capsule, ONE - progress);
  const total = Math.PI * capsule.radius + capsule.height;
  return {
    reach: mirrored.reach,
    height: -mirrored.height,
    rise: -mirrored.rise,
    travelled: total - mirrored.travelled,
  };
};

const capsulePoint = (capsule: Readonly<typeof CAPSULE>, row: number): ProfilePoint => {
  const { capSegments, heightSegments, height, radius } = capsule;
  if (row <= capSegments) {
    return lowerCapPoint(capsule, row / capSegments);
  }
  if (row > capSegments + heightSegments) {
    return upperCapPoint(capsule, (row - capSegments - heightSegments) / capSegments);
  }
  const climbed = ((row - capSegments) / heightSegments) * height;
  return {
    reach: radius,
    height: climbed - height * HALF,
    rise: ZERO,
    travelled: Math.PI * HALF * radius + climbed,
  };
};

const tipShift = (row: number, rows: number, columns: number): number => {
  if (row === ZERO) {
    return -HALF / columns;
  }
  if (row === rows) {
    return HALF / columns;
  }
  return ZERO;
};

const capsuleVertices = (capsule: Readonly<typeof CAPSULE>): readonly SurfaceVertex[] => {
  const columns = capsule.radialSegments;
  const rows = capsule.capSegments * TWO + capsule.heightSegments;
  const total = Math.PI * capsule.radius + capsule.height;
  return gridVertices({ rows, columns }, (row, column) => {
    const point = capsulePoint(capsule, row);
    const across = column / columns;
    const angle = across * TWO_PI;
    const side = vec3(-point.reach * Math.cos(angle), point.height, point.reach * Math.sin(angle));
    return {
      position: side,
      normal: vec3Normalize({ ...side, y: point.rise }),
      uv: vec2(across + tipShift(row, rows, columns), clamp(point.travelled / total, ZERO, ONE)),
    };
  });
};

export const capsuleGeometry = (
  options: Readonly<Partial<typeof CAPSULE>> = {},
): BufferGeometry => {
  const asked = { ...CAPSULE, ...options };
  const capsule = {
    radius: asked.radius,
    height: Math.max(ZERO, asked.height),
    capSegments: Math.max(ONE, Math.floor(asked.capSegments)),
    radialSegments: Math.max(THREE, Math.floor(asked.radialSegments)),
    heightSegments: Math.max(ONE, Math.floor(asked.heightSegments)),
  };
  const rows = capsule.capSegments * TWO + capsule.heightSegments;
  return patchGeometry({
    vertices: capsuleVertices(capsule),
    indices: gridIndices(
      { rows, columns: capsule.radialSegments },
      ([near, far, farNext, nearNext]) => splitQuad([near, nearNext, farNext, far]),
    ),
  });
};
