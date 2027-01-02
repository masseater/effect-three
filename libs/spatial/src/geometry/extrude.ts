import { createShape, triangulateShape } from "@effect-three/math/curves";
import type { spatialCurve } from "@effect-three/math/curves";
import { vec2, vec2Add, vec2Scale, vec3, vec3Add, vec3Scale } from "@effect-three/math/math";
import {
  LAST_OFFSET,
  MIDPOINT,
  NOTHING,
  NO_ITEMS,
  STEP,
  VEC2_SIZE,
  VEC3_SIZE,
  WHOLE,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Array as EffArray, Predicate } from "effect";

import type { BufferGeometry, GeometryGroup, Vec2, Vec3 } from "#/types.ts";

import { computeVertexNormals } from "./attributes.ts";
import { mergeOverlaps, pushDirections } from "./bevel.ts";
import { bufferAttribute, bufferGeometry, withBounds } from "./mesh-helpers.ts";
import { listShapes, windRings } from "./outlines.ts";
import type { ShapeRings } from "./outlines.ts";

/** @hime5 effect-three.geometry.extrude.square */
const SQUARE = createShape([
  { x: 0.5, y: 0.5 },
  { x: -0.5, y: 0.5 },
  { x: -0.5, y: -0.5 },
  { x: 0.5, y: -0.5 },
]);

/** @hime5 effect-three.geometry.extrude.bevel-defaults */
const BEVEL = { thickness: 0.2, inset: 0.1, segments: 3 } as const;

/** @hime5 effect-three.geometry.extrude.no-bevel */
const NO_BEVEL = { thickness: 0, size: 0, offset: 0, segments: 0 };

/** @hime5 effect-three.geometry.extrude.uv-generator */
interface UvGenerator {
  readonly top: (corners: readonly [Vec3, Vec3, Vec3]) => readonly Vec2[];
  readonly side: (corners: readonly [Vec3, Vec3, Vec3, Vec3]) => readonly Vec2[];
}

/** @hime5 effect-three.geometry.extrude.options */
export interface ExtrudeOptions {
  readonly curveSegments?: number;
  readonly steps?: number;
  readonly depth?: number;
  readonly bevelEnabled?: boolean;
  readonly bevelThickness?: number;
  readonly bevelSize?: number;
  readonly bevelOffset?: number;
  readonly bevelSegments?: number;
  readonly extrudePath?: ReturnType<typeof spatialCurve>;
  readonly uvGenerator?: UvGenerator;
}

/** @hime5 effect-three.geometry.extrude.corner */
interface Corner {
  readonly position: Vec3;
  readonly uv: Vec2;
}

/** @hime5 effect-three.geometry.extrude.solid */
interface Solid {
  readonly layers: readonly (readonly Vec3[])[];
  readonly faces: ReturnType<typeof triangulateShape>;
}

const sideUvs: UvGenerator["side"] = (corners) => {
  const [first, second] = corners;
  const isAcross = Math.abs(first.y - second.y) < Math.abs(first.x - second.x);
  return EffArray.map((corner: Vec3) => {
    if (isAcross) {
      return vec2(corner.x, WHOLE - corner.zz);
    }
    return vec2(corner.y, WHOLE - corner.zz);
  })(corners);
};

/** @hime5 effect-three.geometry.extrude.world-uvs */
const WORLD_UVS: UvGenerator = { top: (corners) => corners, side: sideUvs };

const bevelOf = (options: ExtrudeOptions): typeof NO_BEVEL => {
  const { bevelEnabled = true, bevelThickness = BEVEL.thickness } = options;
  if (!bevelEnabled || Predicate.isNotUndefined(options.extrudePath)) {
    return NO_BEVEL;
  }
  return {
    thickness: bevelThickness,
    size: options.bevelSize ?? bevelThickness - BEVEL.inset,
    offset: options.bevelOffset ?? NOTHING,
    segments: options.bevelSegments ?? BEVEL.segments,
  };
};

const pushRing = (ring: readonly Vec2[], size: number): readonly Vec2[] => {
  if (size === NO_ITEMS) {
    return ring;
  }
  return EffArray.zipWith(ring, pushDirections(ring), (point, push) =>
    vec2Add(point, vec2Scale(push, size)),
  );
};

const pushRings = ({ contour, holes }: ShapeRings, size: number): ShapeRings => ({
  contour: pushRing(contour, size),
  holes: EffArray.map((hole: readonly Vec2[]) => pushRing(hole, size))(holes),
});

const liftRings = ({ contour, holes }: ShapeRings, height: number): readonly Vec3[] =>
  EffArray.map((point: Vec2) => vec3(point.x, point.y, height))([...contour, ...holes.flat()]);

const bevelLayers = (rings: ShapeRings, options: ExtrudeOptions): Solid["layers"] => {
  const { offset, segments, size, thickness } = bevelOf(options);
  return EffArray.map(EffArray.range(NOTHING, segments), (step) => {
    const angle = (step / Math.max(WHOLE, segments)) * Math.PI * MIDPOINT;
    return liftRings(
      pushRings(rings, size * Math.sin(angle) + offset),
      thickness * Math.cos(angle),
    );
  }).slice(NOTHING, segments);
};

const mirrorLayer = (layer: readonly Vec3[]): readonly Vec3[] =>
  EffArray.map((point: Vec3) => vec3(point.x, point.y, -point.zz))(layer);

const raiseLayer =
  (height: number) =>
  (layer: readonly Vec3[]): readonly Vec3[] =>
    EffArray.map((point: Vec3) => vec3(point.x, point.y, point.zz + height))(layer);

const pathLayers = (
  rings: ShapeRings,
  path: ReturnType<typeof spatialCurve>,
  steps: number,
): Solid["layers"] => {
  const { normals, binormals } = path.computeFrenetFrames(steps, path.closed);
  const flat = liftRings(rings, NOTHING);
  return EffArray.map((center: Vec3, step) => {
    const across = normals[step] ?? vec3();
    const up = binormals[step] ?? vec3();
    return EffArray.map(({ x, y }: Vec3) =>
      vec3Add(vec3Add(center, vec3Scale(across, x)), vec3Scale(up, y)),
    )(flat);
  })(path.getSpacedPoints(steps));
};

const straightLayers = (rings: ShapeRings, options: ExtrudeOptions): Solid["layers"] => {
  const { steps = WHOLE, depth = WHOLE } = options;
  const { offset, size } = bevelOf(options);
  const widest = liftRings(pushRings(rings, size + offset), NOTHING);
  const slopes = bevelLayers(rings, options);
  return [
    ...EffArray.map(mirrorLayer)(slopes),
    ...EffArray.makeBy(steps + STEP, (step) => raiseLayer((depth / steps) * step)(widest)),
    ...EffArray.map(raiseLayer(depth))(EffArray.reverse(slopes)),
  ];
};

const lidRings = (rings: ShapeRings, options: ExtrudeOptions): ShapeRings => {
  const { offset, segments } = bevelOf(options);
  if (segments === NOTHING) {
    return rings;
  }
  return pushRings(rings, offset);
};

const solidOf = (rings: ShapeRings, options: ExtrudeOptions): Solid => {
  const { extrudePath, steps = WHOLE } = options;
  const { contour, holes } = lidRings(rings, options);
  const faces = triangulateShape(contour, holes);
  if (Predicate.isNotUndefined(extrudePath)) {
    return { layers: pathLayers(rings, extrudePath, steps), faces };
  }
  return { layers: straightLayers(rings, options), faces };
};

const lidCorners = (
  layer: readonly Vec3[],
  faces: Solid["faces"],
  uvs: UvGenerator,
): readonly Corner[] => {
  const corners: Corner[] = [];
  for (const [first, second, third] of faces) {
    const triangle = [
      layer[first] ?? vec3(),
      layer[second] ?? vec3(),
      layer[third] ?? vec3(),
    ] as const;
    corners.push(
      ...EffArray.zipWith(triangle, uvs.top(triangle), (position, uv) => ({ position, uv })),
    );
  }
  return corners;
};

const wallQuad = (
  lower: readonly Vec3[],
  upper: readonly Vec3[],
  ends: Readonly<{ from: number; to: number }>,
): readonly [Vec3, Vec3, Vec3, Vec3] => [
  lower[ends.from] ?? vec3(),
  lower[ends.to] ?? vec3(),
  upper[ends.to] ?? vec3(),
  upper[ends.from] ?? vec3(),
];

const quadCorners = (
  quad: readonly [Vec3, Vec3, Vec3, Vec3],
  uvs: UvGenerator,
): readonly Corner[] => {
  const [first = vec2(), second = vec2(), third = vec2(), fourth = vec2()] = uvs.side(quad);
  const near = { position: quad[X_OFFSET], uv: first };
  const next = { position: quad[Y_OFFSET], uv: second };
  const far = { position: quad[Z_OFFSET], uv: third };
  const last = { position: quad[W_OFFSET], uv: fourth };
  return [near, next, last, next, far, last];
};

const ringWalls = (
  { layers }: Solid,
  ring: Readonly<{ start: number; size: number }>,
  uvs: UvGenerator,
): readonly Corner[] => {
  const corners: Corner[] = [];
  for (let step = ring.size - LAST_OFFSET; step >= NOTHING; step -= STEP) {
    const from = ring.start + step;
    const to = ring.start + ((step + ring.size - LAST_OFFSET) % ring.size);
    for (const [lower, upper] of EffArray.zip(layers, layers.slice(WHOLE))) {
      corners.push(...quadCorners(wallQuad(lower, upper, { from, to }), uvs));
    }
  }
  return corners;
};

const wallCorners = (
  solid: Solid,
  { contour, holes }: ShapeRings,
  uvs: UvGenerator,
): readonly Corner[] => {
  const corners: Corner[] = [];
  let start = 0;
  for (const { length: size } of [contour, ...holes]) {
    corners.push(...ringWalls(solid, { start, size }, uvs));
    start += size;
  }
  return corners;
};

const extrudeShape = (
  shape: typeof SQUARE,
  options: ExtrudeOptions,
): Readonly<{ lids: readonly Corner[]; walls: readonly Corner[] }> => {
  const { uvGenerator: uvs = WORLD_UVS } = options;
  const wound = windRings(shape, options.curveSegments);
  const rings = {
    contour: mergeOverlaps(wound.contour),
    holes: EffArray.map(mergeOverlaps)(wound.holes),
  };
  const solid = solidOf(rings, options);
  const bottom = EffArray.map(
    ([first, second, third]: Solid["faces"][number]) => [third, second, first] as const,
  )(solid.faces);
  return {
    lids: [
      ...lidCorners(solid.layers[X_OFFSET] ?? [], bottom, uvs),
      ...lidCorners(solid.layers[solid.layers.length - LAST_OFFSET] ?? [], solid.faces, uvs),
    ],
    walls: wallCorners(solid, rings, uvs),
  };
};

const cornersGeometry = (
  corners: readonly Corner[],
  groups: readonly GeometryGroup[],
): BufferGeometry => {
  const positions: number[] = [];
  const uvs: number[] = [];
  for (const { position, uv } of corners) {
    positions.push(position.x, position.y, position.zz);
    uvs.push(uv.x, uv.y);
  }
  const geometry = bufferGeometry(
    {
      position: bufferAttribute(new Float32Array(positions), VEC3_SIZE),
      uv: bufferAttribute(new Float32Array(uvs), VEC2_SIZE),
    },
    { groups },
  );
  return withBounds(computeVertexNormals(geometry));
};

export const extrudeGeometry = (
  shapes: typeof SQUARE | readonly (typeof SQUARE)[] = SQUARE,
  options: ExtrudeOptions = {},
): BufferGeometry => {
  const corners: Corner[] = [];
  const groups: GeometryGroup[] = [];
  for (const shape of listShapes(shapes)) {
    const { lids, walls } = extrudeShape(shape, options);
    groups.push(
      { start: corners.length, count: lids.length, materialIndex: 0 },
      { start: corners.length + lids.length, count: walls.length, materialIndex: 1 },
    );
    corners.push(...lids, ...walls);
  }
  return cornersGeometry(corners, groups);
};
