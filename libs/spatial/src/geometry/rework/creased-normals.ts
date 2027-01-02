import { vec3, vec3Add, vec3Cross, vec3Dot, vec3Normalize, vec3Sub } from "@effect-three/math/math";
import { TRIANGLE_CORNERS, VEC3_SIZE, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Option, Record as EffRecord } from "effect";

import { toNonIndexed } from "#/geometry/attributes.ts";
import { bufferAttribute, readVec3, writeVec3 } from "#/geometry/mesh-helpers.ts";
import type { BufferGeometry, Vec3 } from "#/types.ts";

/** @hime5 effect-three.geometry.creased-normals.sixth-turn */
const DEFAULT_CREASE = 1.0471975511965976;

/** @hime5 effect-three.geometry.creased-normals.limits */
const CREASE = { tolerance: 1e-4, rounding: 1e-10 } as const;

const faceNormals = (places: readonly Vec3[]): readonly Vec3[] =>
  EffArray.map(([first = vec3(), second = vec3(), third = vec3()]: readonly Vec3[]) =>
    vec3Normalize(vec3Cross(vec3Sub(third, second), vec3Sub(first, second))),
  )(EffArray.chunksOf(TRIANGLE_CORNERS)(places));

const placeKey =
  (scale: number) =>
  ({ x, y, zz }: Vec3): string =>
    EffArray.join(
      EffArray.map((value: number) => String(Math.trunc(value * scale)))([x, y, zz]),
      ",",
    );

const facesByPlace = (keys: readonly string[]): ReadonlyMap<string, readonly number[]> => {
  const faces = new Map<string, number[]>();
  for (const [corner, key] of keys.entries()) {
    faces.getOrInsert(key, []).push(Math.floor(corner / TRIANGLE_CORNERS));
  }
  return faces;
};

const smoothNormal = (own: Vec3, neighbors: readonly Vec3[], creaseDot: number): Vec3 => {
  let sum = vec3();
  for (const neighbor of neighbors) {
    if (vec3Dot(own, neighbor) > creaseDot) {
      sum = vec3Add(sum, neighbor);
    }
  }
  return vec3Normalize(sum);
};

const creasedNormals = (
  places: readonly Vec3[],
  angle: number,
  tolerance: number,
): Float32Array => {
  const scale = (WHOLE + CREASE.rounding) / Math.max(tolerance, Number.EPSILON);
  const keys = EffArray.map(placeKey(scale))(places);
  const normals = faceNormals(places);
  const faces = facesByPlace(keys);
  const array = new Float32Array(places.length * VEC3_SIZE);
  for (const [corner, key] of keys.entries()) {
    const own = normals[Math.floor(corner / TRIANGLE_CORNERS)] ?? vec3();
    const neighbors = EffArray.map((face: number) => normals[face] ?? own)(faces.get(key) ?? []);
    writeVec3(array, corner, smoothNormal(own, neighbors, Math.cos(angle)));
  }
  return array;
};

export const toCreasedNormals = (
  geometry: BufferGeometry,
  angle: number = DEFAULT_CREASE,
  tolerance: number = CREASE.tolerance,
): BufferGeometry => {
  const flat = toNonIndexed(geometry);
  return EffRecord.get(flat.attributes, "position").pipe(
    Option.map(({ array, count, itemSize }) => {
      const places = EffArray.makeBy(count, (vertex) => readVec3(array, vertex, itemSize));
      const normal = bufferAttribute(creasedNormals(places, angle, tolerance), VEC3_SIZE);
      return { ...flat, attributes: { ...flat.attributes, normal } };
    }),
    Option.getOrElse(() => flat),
  );
};
