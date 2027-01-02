import { createShape, isClockWise, triangulateShape } from "@effect-three/math/curves";
import { vec2Equals, vec3 } from "@effect-three/math/math";
import { NOTHING, VEC2_SIZE, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Option } from "effect";

import type { BufferGeometry, GeometryGroup, Vec2 } from "#/types.ts";

import { patchGeometry, shiftIndices } from "./surface.ts";
import type { SurfacePatch, SurfaceVertex } from "./surface.ts";

/** @hime5 effect-three.geometry.outlines.curve-segments */
const CURVE_SEGMENTS = 12;

/** @hime5 effect-three.geometry.outlines.triangle */
const TRIANGLE = createShape([
  { x: 0, y: 0.5 },
  { x: -0.5, y: -0.5 },
  { x: 0.5, y: -0.5 },
]);

/** @hime5 effect-three.geometry.outlines.rings */
export interface ShapeRings {
  readonly contour: readonly Vec2[];
  readonly holes: readonly (readonly Vec2[])[];
}

const wind = (ring: readonly Vec2[], clockwise: boolean): readonly Vec2[] => {
  if (isClockWise(ring) === clockwise) {
    return ring;
  }
  return EffArray.reverse(ring);
};

export const windRings = (shape: typeof TRIANGLE, curveSegments = CURVE_SEGMENTS): ShapeRings => {
  const { shape: contour, holes } = shape.extractPoints(curveSegments);
  return {
    contour: wind(contour, true),
    holes: EffArray.map((hole: readonly Vec2[]) => wind(hole, false))(holes),
  };
};

const dropClosingPoint = (ring: readonly Vec2[]): readonly Vec2[] => {
  const ends = Option.all([EffArray.head(ring), EffArray.last(ring)]);
  if (ring.length > VEC2_SIZE && Option.exists(ends, ([first, last]) => vec2Equals(first, last))) {
    return ring.slice(NOTHING, -WHOLE);
  }
  return ring;
};

const flatVertex = (point: Vec2): SurfaceVertex => ({
  position: vec3(point.x, point.y, NOTHING),
  normal: vec3(NOTHING, NOTHING, WHOLE),
  uv: point,
});

export const listShapes = (
  shapes: typeof TRIANGLE | readonly (typeof TRIANGLE)[],
): readonly (typeof TRIANGLE)[] => EffArray.ensure(shapes);

const groupsFor = (
  shapes: typeof TRIANGLE | readonly (typeof TRIANGLE)[],
  groups: readonly GeometryGroup[],
): readonly GeometryGroup[] => {
  if (EffArray.isArray(shapes)) {
    return groups;
  }
  return [];
};

const lidPatch = (shape: typeof TRIANGLE, curveSegments: number): SurfacePatch => {
  const rings = windRings(shape, curveSegments);
  const contour = dropClosingPoint(rings.contour);
  const holes = EffArray.map(dropClosingPoint)(rings.holes);
  return {
    vertices: EffArray.map(flatVertex)([...contour, ...holes.flat()]),
    indices: triangulateShape(contour, holes).flat(),
  };
};

export const shapeGeometry = (
  shapes: typeof TRIANGLE | readonly (typeof TRIANGLE)[] = TRIANGLE,
  curveSegments = CURVE_SEGMENTS,
): BufferGeometry => {
  const vertices: SurfaceVertex[] = [];
  const indices: number[] = [];
  const groups: GeometryGroup[] = [];
  for (const shape of listShapes(shapes)) {
    const lid = lidPatch(shape, curveSegments);
    groups.push({ start: indices.length, count: lid.indices.length, materialIndex: groups.length });
    indices.push(...shiftIndices(lid.indices, vertices.length));
    vertices.push(...lid.vertices);
  }
  return patchGeometry({ vertices, indices }, groupsFor(shapes, groups));
};
