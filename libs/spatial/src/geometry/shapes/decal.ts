import {
  euler,
  mat3NormalMatrix,
  mat4Compose,
  mat4Identity,
  mat4Invert,
  quatFromEuler,
  vec3,
  vec3ApplyMat3,
  vec3ApplyMat4,
  vec3Dot,
  vec3Normalize,
  vec3ToArray,
} from "@effect-three/math/math";
import { MIDPOINT, NO_ITEMS, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Option, Record as EffRecord } from "effect";

import { forEachTriangle, readVec3 } from "#/geometry/mesh-helpers.ts";
import type { BufferAttribute, BufferGeometry, Mat4, Vec3 } from "#/types.ts";

import { assembleSurface } from "./assemble.ts";
import { clipDecal } from "./decal-clip.ts";
import type { DecalCorner, DecalTriangle } from "./decal-clip.ts";

/** @hime5 effect-three.geometry.decal.options */
interface DecalOptions {
  readonly geometry: BufferGeometry;
  readonly matrixWorld?: Mat4;
  readonly position?: Vec3;
  readonly orientation?: ReturnType<typeof euler>;
  readonly size?: Vec3;
}

/** @hime5 effect-three.geometry.decal.clip-planes */
const CLIP_PLANES: readonly Vec3[] = [
  { x: 1, y: 0, zz: 0 },
  { x: -1, y: 0, zz: 0 },
  { x: 0, y: 1, zz: 0 },
  { x: 0, y: -1, zz: 0 },
  { x: 0, y: 0, zz: 1 },
  { x: 0, y: 0, zz: -1 },
];

const readCorner = (attribute: Option.Option<BufferAttribute>, vertex: number): Vec3 =>
  attribute.pipe(
    Option.map(({ array }) => readVec3(array, vertex)),
    Option.getOrElse(() => vec3()),
  );

const projectTriangles = (
  { geometry, matrixWorld = mat4Identity() }: DecalOptions,
  projector: Mat4,
): readonly DecalTriangle[] => {
  const normals = EffRecord.get(geometry.attributes, "normal");
  const positions = EffRecord.get(geometry.attributes, "position");
  const inverse = mat4Invert(projector);
  const normalMatrix = mat3NormalMatrix(matrixWorld);
  const cornerAt = (vertex: number): DecalCorner => ({
    place: vec3ApplyMat4(vec3ApplyMat4(readCorner(positions, vertex), matrixWorld), inverse),
    normal: vec3Normalize(vec3ApplyMat3(readCorner(normals, vertex), normalMatrix)),
  });
  const triangles: DecalTriangle[] = [];
  forEachTriangle(geometry, ([first, second, third]) => {
    triangles.push([cornerAt(first), cornerAt(second), cornerAt(third)]);
  });
  return triangles;
};

const clipToBox = (triangles: readonly DecalTriangle[], size: Vec3): readonly DecalCorner[] => {
  let inside = triangles;
  for (const plane of CLIP_PLANES) {
    const cut = { plane, reach: MIDPOINT * Math.abs(vec3Dot(size, plane)) };
    inside = EffArray.flatMap(clipDecal(cut))(inside);
  }
  return inside.flat();
};

export const decalGeometry = (options: DecalOptions): BufferGeometry => {
  const { orientation = euler(), position = vec3(), size = vec3(WHOLE, WHOLE, WHOLE) } = options;
  const projector = mat4Compose(position, quatFromEuler(orientation), vec3(WHOLE, WHOLE, WHOLE));
  const corners = clipToBox(projectTriangles(options, projector), size);
  const places = EffArray.flatMap(({ place }: DecalCorner) =>
    vec3ToArray(vec3ApplyMat4(place, projector)),
  )(corners);
  const uvs = EffArray.flatMap(({ place }: DecalCorner) => [
    MIDPOINT + place.x / size.x,
    MIDPOINT + place.y / size.y,
  ])(corners);
  if (!EffRecord.has(options.geometry.attributes, "normal") || corners.length === NO_ITEMS) {
    return assembleSurface({ places, uvs });
  }
  const normals = EffArray.flatMap(({ normal }: DecalCorner) => vec3ToArray(normal))(corners);
  return assembleSurface({ places, uvs, normals });
};
