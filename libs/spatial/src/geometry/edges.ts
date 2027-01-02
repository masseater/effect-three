import { ONE } from "@effect-three/core/numbers";
import { degToRad, triangleNormal, vec3Dot } from "@effect-three/math/math";
import { Array as EffArray, Option, Predicate, Record as EffRecord } from "effect";

import type { BufferAttribute, BufferGeometry, Vec3 } from "#/types.ts";

import { bufferGeometry, forEachTriangle, readVec3 } from "./mesh-helpers.ts";
import { linesGeometry } from "./surface.ts";

/** @hime5 effect-three.geometry.edges.precision */
const PRECISION = 1e4;

/** @hime5 effect-three.geometry.edges.triangle */
type TrianglePoints = readonly [Vec3, Vec3, Vec3];

/** @hime5 effect-three.geometry.edges.side */
interface TriangleSide {
  readonly start: Vec3;
  readonly end: Vec3;
  readonly normal: Vec3;
}

const roundedKey = (point: Vec3): string =>
  `${Math.round(point.x * PRECISION)},${Math.round(point.y * PRECISION)},${Math.round(point.zz * PRECISION)}`;

const exactKey = (point: Vec3): string => `${point.x},${point.y},${point.zz}`;

const listTriangles = (
  geometry: BufferGeometry,
  position: BufferAttribute,
): readonly TrianglePoints[] => {
  const triangles: TrianglePoints[] = [];
  forEachTriangle(geometry, ([first, second, third]) => {
    triangles.push([
      readVec3(position.array, first, position.itemSize),
      readVec3(position.array, second, position.itemSize),
      readVec3(position.array, third, position.itemSize),
    ]);
  });
  return triangles;
};

const sidesOf = (triangle: TrianglePoints): readonly TriangleSide[] => {
  const [first, second, third] = triangle;
  const normal = triangleNormal({ first, second, third });
  return [
    { start: first, end: second, normal },
    { start: second, end: third, normal },
    { start: third, end: first, normal },
  ];
};

const isCollapsed = (triangle: TrianglePoints): boolean =>
  EffArray.dedupe(EffArray.map(roundedKey)(triangle)).length < triangle.length;

const sideKeys = ({ start, end }: TriangleSide): Readonly<{ along: string; against: string }> => {
  const from = roundedKey(start);
  const to = roundedKey(end);
  return { along: `${from}_${to}`, against: `${to}_${from}` };
};

const isSharp =
  (first: TriangleSide, limit: number) =>
  (second: TriangleSide): boolean =>
    vec3Dot(first.normal, second.normal) <= limit;

const sharpSides = (
  triangles: readonly TrianglePoints[],
  limit: number,
): readonly TriangleSide[] => {
  const open = new Map<string, Option.Option<TriangleSide>>();
  const sharp: TriangleSide[] = [];
  for (const side of EffArray.flatMap(sidesOf)(triangles)) {
    const { against, along } = sideKeys(side);
    const facing = Option.flatten(Option.fromUndefinedOr(open.get(against)));
    if (Option.isSome(facing)) {
      open.set(against, Option.none());
      sharp.push(...EffArray.filter([side], isSharp(facing.value, limit)));
    } else {
      open.getOrInsert(along, Option.some(side));
    }
  }
  return [...sharp, ...EffArray.getSomes(open.values())];
};

const sidePoints = (sides: readonly TriangleSide[]): readonly Vec3[] =>
  EffArray.flatMap(({ start, end }: TriangleSide) => [start, end])(sides);

const outlineWith = (
  geometry: BufferGeometry,
  choose: (triangles: readonly TrianglePoints[]) => readonly TriangleSide[],
): BufferGeometry =>
  Option.match(EffRecord.get(geometry.attributes, "position"), {
    onNone: () => bufferGeometry({}),
    onSome: (position) => {
      const sides = choose(listTriangles(geometry, position));
      return linesGeometry(sidePoints(sides));
    },
  });

export const edgesGeometry = (geometry: BufferGeometry, thresholdAngle = ONE): BufferGeometry =>
  outlineWith(geometry, (triangles) =>
    sharpSides(
      EffArray.filter<TrianglePoints>(Predicate.not(isCollapsed))(triangles),
      Math.cos(degToRad(thresholdAngle)),
    ),
  );

const uniqueSides = (triangles: readonly TrianglePoints[]): readonly TriangleSide[] => {
  const seen = new Set<string>();
  const sides: TriangleSide[] = [];
  for (const side of EffArray.flatMap(sidesOf)(triangles)) {
    const start = exactKey(side.start);
    const end = exactKey(side.end);
    if (!seen.has(`${start}-${end}`)) {
      sides.push(side);
    }
    seen.add(`${start}-${end}`).add(`${end}-${start}`);
  }
  return sides;
};

export const wireframeGeometry = (geometry: BufferGeometry): BufferGeometry =>
  outlineWith(geometry, uniqueSides);
