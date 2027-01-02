import { vec3, vec3Add, vec3Scale, vec3Sub } from "@effect-three/math/math";
import { NOTHING, VEC3_SIZE } from "@effect-three/numbers";
import { Array as EffArray, Option, Record as EffRecord } from "effect";

import { bufferAttribute, readVec3, writeVec3 } from "#/geometry/mesh-helpers.ts";
import type { BufferAttribute, BufferGeometry, Vec3 } from "#/types.ts";

/** @hime5 effect-three.geometry.morphed-attributes.source */
interface MorphSource {
  readonly geometry: BufferGeometry;
  readonly morphTargetInfluences?: readonly number[];
  readonly isGrouped?: boolean;
  readonly bendVertex?: (place: Vec3, vertex: number, weight: number) => Vec3;
}

/** @hime5 effect-three.geometry.morphed-attributes.morphed-surface */
interface MorphedAttributes {
  readonly position: BufferAttribute;
  readonly normal: Option.Option<BufferAttribute>;
}

/** @hime5 effect-three.geometry.morphed-attributes.span */
interface DrawnSpan {
  readonly start: number;
  readonly end: number;
}

/** @hime5 effect-three.geometry.morphed-attributes.morph-set */
interface MorphSet {
  readonly influences: readonly number[];
  readonly isRelative: boolean;
  readonly targets: readonly BufferAttribute[];
}

const drawnSpans = (
  { drawRange, groups }: BufferGeometry,
  isGrouped: boolean,
  count: number,
): readonly DrawnSpan[] => {
  const drawn = drawRange ?? { start: 0, count: Number.POSITIVE_INFINITY };
  const end = Math.min(count, drawn.start + drawn.count);
  if (!isGrouped) {
    return [{ start: Math.max(drawn.start, NOTHING), end }];
  }
  return EffArray.map((group: BufferGeometry["groups"][number]) => ({
    start: Math.max(group.start, drawn.start),
    end: Math.min(end, group.start + group.count),
  }))(groups);
};

const drawnVertices = (
  geometry: BufferGeometry,
  isGrouped: boolean,
  vertexCount: number,
): ReadonlySet<number> => {
  const corners = geometry.index.pipe(
    Option.map(({ array }) => [...array]),
    Option.getOrElse(() => EffArray.makeBy(vertexCount, (vertex) => vertex)),
  );
  const spans = drawnSpans(geometry, isGrouped, corners.length);
  return new Set(EffArray.flatMap(({ end, start }: DrawnSpan) => corners.slice(start, end))(spans));
};

const morphVertex = (
  place: Vec3,
  vertex: number,
  { influences, isRelative, targets }: MorphSet,
): Vec3 => {
  let moved = vec3();
  const origin = vec3Scale(place, Number(!isRelative));
  for (const [order, { array }] of targets.entries()) {
    const target = vec3Sub(readVec3(array, vertex), origin);
    moved = vec3Add(moved, vec3Scale(target, influences[order] ?? NOTHING));
  }
  return vec3Add(place, moved);
};

const keepPlace = (place: Vec3): Vec3 => place;

const morphAttribute = (
  source: MorphSource,
  name: string,
  attribute: BufferAttribute,
): BufferAttribute => {
  const { bendVertex = keepPlace, geometry, morphTargetInfluences = [] } = source;
  const morphs = {
    influences: morphTargetInfluences,
    isRelative: geometry.morphTargetsRelative ?? false,
    targets: EffRecord.get(geometry.morphAttributes ?? {}, name).pipe(
      Option.getOrElse((): readonly BufferAttribute[] => []),
    ),
  };
  const array = new Float32Array(attribute.count * VEC3_SIZE);
  for (const vertex of drawnVertices(geometry, source.isGrouped ?? false, attribute.count)) {
    const place = morphVertex(readVec3(attribute.array, vertex), vertex, morphs);
    writeVec3(array, vertex, bendVertex(place, vertex, Number(name !== "normal")));
  }
  return bufferAttribute(array, VEC3_SIZE);
};

export const computeMorphedAttributes = (source: MorphSource): Option.Option<MorphedAttributes> => {
  const { attributes } = source.geometry;
  return EffRecord.get(attributes, "position").pipe(
    Option.map((position) => ({
      position: morphAttribute(source, "position", position),
      normal: EffRecord.get(attributes, "normal").pipe(
        Option.map((normal) => morphAttribute(source, "normal", normal)),
      ),
    })),
  );
};
