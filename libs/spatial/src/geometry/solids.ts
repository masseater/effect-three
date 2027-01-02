import { clamp, vec2, vec3, vec3Normalize } from "@effect-three/math/math";
import {
  FLIPPED,
  LAST_OFFSET,
  MIDPOINT,
  NOTHING,
  STEP,
  TRIANGLE_CORNERS,
  TWICE,
  TWO_PI,
  WHOLE,
} from "@effect-three/numbers";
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
  if (height === NOTHING) {
    return NOTHING;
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
        height * MIDPOINT - down * height,
        reach * Math.cos(angle),
      ),
      normal: vec3Normalize(vec3(Math.sin(angle), slope, Math.cos(angle))),
      uv: vec2(across, WHOLE - down),
    };
  });
};

const torsoCell = (
  cylinder: Readonly<typeof CYLINDER>,
  row: number,
  column: number,
): readonly number[] => {
  const near = row * (cylinder.radialSegments + STEP) + column;
  const far = near + cylinder.radialSegments + STEP;
  const indices: number[] = [];
  if (cylinder.radiusTop > NOTHING || row !== NOTHING) {
    indices.push(near, far, near + STEP);
  }
  if (cylinder.radiusBottom > NOTHING || row !== cylinder.heightSegments - LAST_OFFSET) {
    indices.push(far, far + STEP, near + STEP);
  }
  return indices;
};

const torsoPatch = (cylinder: Readonly<typeof CYLINDER>): SurfacePatch => {
  const indices: number[] = [];
  for (let column = 0; column < cylinder.radialSegments; column += STEP) {
    for (let row = 0; row < cylinder.heightSegments; row += STEP) {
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
  const height = cylinder.height * MIDPOINT * side;
  const normal = vec3(NOTHING, side, NOTHING);
  const center = { position: vec3(NOTHING, height, NOTHING), normal, uv: vec2(MIDPOINT, MIDPOINT) };
  const rim = EffArray.makeBy(cylinder.radialSegments + STEP, (step) => {
    const angle = (step / cylinder.radialSegments) * cylinder.thetaLength + cylinder.thetaStart;
    return {
      position: vec3(reach * Math.sin(angle), height, reach * Math.cos(angle)),
      normal,
      uv: vec2(Math.cos(angle) * MIDPOINT + MIDPOINT, Math.sin(angle) * MIDPOINT * side + MIDPOINT),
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
  for (let center = 0; center < cylinder.radialSegments; center += STEP) {
    const rim = cylinder.radialSegments + center;
    if (side > NOTHING) {
      indices.push(rim, rim + STEP, center);
    } else {
      indices.push(rim + STEP, rim, center);
    }
  }
  return { vertices: capVertices(cylinder, reach, side), indices };
};

const cylinderPatches = (
  cylinder: Readonly<typeof CYLINDER>,
): readonly Readonly<{ patch: SurfacePatch; materialIndex: number }>[] => {
  const patches = [{ patch: torsoPatch(cylinder), materialIndex: 0 }];
  if (!cylinder.openEnded && cylinder.radiusTop > NOTHING) {
    patches.push({ patch: capPatch(cylinder, cylinder.radiusTop, WHOLE), materialIndex: 1 });
  }
  if (!cylinder.openEnded && cylinder.radiusBottom > NOTHING) {
    patches.push({ patch: capPatch(cylinder, cylinder.radiusBottom, FLIPPED), materialIndex: 2 });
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
  radius = WHOLE,
  ...options
}: Readonly<
  Partial<{ radius: number } & Omit<typeof CYLINDER, "radiusTop" | "radiusBottom">>
> = {}): BufferGeometry => cylinderGeometry({ ...options, radiusTop: 0, radiusBottom: radius });

const lowerCapPoint = (
  { radius, height }: Readonly<typeof CAPSULE>,
  progress: number,
): ProfilePoint => {
  const angle = progress * Math.PI * MIDPOINT;
  const rise = -radius * Math.cos(angle);
  return {
    reach: radius * Math.sin(angle),
    height: rise - height * MIDPOINT,
    rise,
    travelled: angle * radius,
  };
};

const upperCapPoint = (capsule: Readonly<typeof CAPSULE>, progress: number): ProfilePoint => {
  const mirrored = lowerCapPoint(capsule, WHOLE - progress);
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
    height: climbed - height * MIDPOINT,
    rise: 0,
    travelled: Math.PI * MIDPOINT * radius + climbed,
  };
};

const tipShift = (row: number, rows: number, columns: number): number => {
  if (row === NOTHING) {
    return -MIDPOINT / columns;
  }
  if (row === rows) {
    return MIDPOINT / columns;
  }
  return NOTHING;
};

const capsuleVertices = (capsule: Readonly<typeof CAPSULE>): readonly SurfaceVertex[] => {
  const columns = capsule.radialSegments;
  const rows = capsule.capSegments * TWICE + capsule.heightSegments;
  const total = Math.PI * capsule.radius + capsule.height;
  return gridVertices({ rows, columns }, (row, column) => {
    const point = capsulePoint(capsule, row);
    const across = column / columns;
    const angle = across * TWO_PI;
    const side = vec3(-point.reach * Math.cos(angle), point.height, point.reach * Math.sin(angle));
    return {
      position: side,
      normal: vec3Normalize({ ...side, y: point.rise }),
      uv: vec2(
        across + tipShift(row, rows, columns),
        clamp(point.travelled / total, NOTHING, WHOLE),
      ),
    };
  });
};

export const capsuleGeometry = (
  options: Readonly<Partial<typeof CAPSULE>> = {},
): BufferGeometry => {
  const asked = { ...CAPSULE, ...options };
  const capsule = {
    radius: asked.radius,
    height: Math.max(NOTHING, asked.height),
    capSegments: Math.max(WHOLE, Math.floor(asked.capSegments)),
    radialSegments: Math.max(TRIANGLE_CORNERS, Math.floor(asked.radialSegments)),
    heightSegments: Math.max(WHOLE, Math.floor(asked.heightSegments)),
  };
  const rows = capsule.capSegments * TWICE + capsule.heightSegments;
  return patchGeometry({
    vertices: capsuleVertices(capsule),
    indices: gridIndices(
      { rows, columns: capsule.radialSegments },
      ([near, far, farNext, nearNext]) => splitQuad([near, nearNext, farNext, far]),
    ),
  });
};
