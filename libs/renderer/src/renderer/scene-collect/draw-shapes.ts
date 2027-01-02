import {
  CUBE_FACES,
  NOTHING,
  STEP,
  TRIANGLE_CORNERS,
  TWICE,
  VEC3_SIZE,
  WHOLE,
  Y_OFFSET,
} from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate, Record as EffRecord } from "effect";

import type { BufferGeometry } from "#/renderer/contract.ts";
import type { DrawRangeSlice, SceneDrawItem } from "#/renderer/scene-input/index.ts";
import { readAttrVersion } from "#/renderer/scene-input/index.ts";
import type { MaterialDescriptor } from "#/types.ts";

/** @hime5 effect-three.renderer.draw-shapes.topologies */
const TOPOLOGIES: Readonly<Record<string, SceneDrawItem["topology"]>> = {
  line: "line-strip",
  "line-loop": "line-strip",
  "line-segments": "line-list",
  points: "point-list",
};

export const isMarkKind = (kind: unknown): boolean =>
  kind === "sprite" || (Predicate.isString(kind) && Predicate.isNotUndefined(TOPOLOGIES[kind]));

const isWired = (kind: string, { wireframe }: MaterialDescriptor): boolean =>
  wireframe && Predicate.isUndefined(TOPOLOGIES[kind]);

export const resolveTopology = (
  kind: string,
  material: MaterialDescriptor,
): SceneDrawItem["topology"] => {
  if (isWired(kind, material)) {
    return "line-list";
  }
  return TOPOLOGIES[kind] ?? "triangle-list";
};

/** @hime5 effect-three.renderer.draw-shapes.derived */
interface DerivedIndex {
  readonly source: unknown;
  readonly stamp: string;
  readonly index: BufferGeometry["index"];
  readonly key: object;
}

/** @hime5 effect-three.renderer.draw-shapes.recipe */
interface IndexRecipe {
  readonly name: "wire" | "loop";
  readonly stamp: string;
  readonly build: (indices: ArrayLike<number>) => Uint32Array;
}

/** @hime5 effect-three.renderer.draw-shapes.cache */
const DERIVED = new WeakMap<object, Map<IndexRecipe["name"], DerivedIndex>>();

const vertexCountOf = ({ attributes }: BufferGeometry): number =>
  Option.match(EffRecord.get(attributes, "position"), {
    onNone: () => NOTHING,
    onSome: ({ count }) => count,
  });

const sourceIndices = (geometry: BufferGeometry): ArrayLike<number> =>
  Option.match(geometry.index, {
    onNone: () => Uint32Array.from({ length: vertexCountOf(geometry) }, (_vert, idx) => idx),
    onSome: ({ array }) => array,
  });

const indexAttribute = (array: Uint32Array): BufferGeometry["index"] =>
  Option.some({
    array,
    itemSize: 1,
    normalized: false,
    count: array.length,
    usage: "static-draw",
    stepMode: "vertex",
    dynamic: false,
  });

const stampOf = (geometry: BufferGeometry, recipe: IndexRecipe): string => {
  const version = Option.match(geometry.index, { onNone: () => NOTHING, onSome: readAttrVersion });
  return `${String(vertexCountOf(geometry))}:${String(version)}:${recipe.stamp}`;
};

const sourceOf = ({ index }: BufferGeometry): unknown =>
  index.pipe(
    Option.map(({ array }) => array),
    Option.getOrUndefined,
  );

const isCurrent = (last: DerivedIndex, geometry: BufferGeometry, recipe: IndexRecipe): boolean =>
  last.source === sourceOf(geometry) && last.stamp === stampOf(geometry, recipe);

const buildIndex = (geometry: BufferGeometry, recipe: IndexRecipe): DerivedIndex => ({
  source: sourceOf(geometry),
  stamp: stampOf(geometry, recipe),
  index: indexAttribute(recipe.build(sourceIndices(geometry))),
  key: {},
});

const deriveIndex = (item: SceneDrawItem, recipe: IndexRecipe): DerivedIndex => {
  const { geometry } = item;
  const known = DERIVED.getOrInsertComputed(item.geometryKey ?? geometry, () => new Map());
  const last = Option.fromUndefinedOr(known.get(recipe.name));
  if (Option.isSome(last) && isCurrent(last.value, geometry, recipe)) {
    return last.value;
  }
  const next = buildIndex(geometry, recipe);
  known.set(recipe.name, next);
  return next;
};

const withIndex = (item: SceneDrawItem, recipe: IndexRecipe): SceneDrawItem => {
  const { index, key } = deriveIndex(item, recipe);
  return { ...item, geometry: { ...item.geometry, index }, geometryKey: key };
};

const wireIndices = (indices: ArrayLike<number>): Uint32Array => {
  const edges = new Uint32Array(Math.floor(indices.length / VEC3_SIZE) * CUBE_FACES);
  for (let edge = 0; edge < edges.length / TWICE; edge += STEP) {
    const corner = edge % TRIANGLE_CORNERS;
    const first = edge - corner;
    edges[edge * TWICE] = indices[edge] ?? NOTHING;
    edges[edge * TWICE + Y_OFFSET] =
      indices[first + ((corner + Y_OFFSET) % TRIANGLE_CORNERS)] ?? NOTHING;
  }
  return edges;
};

const doubled = <TRange extends Readonly<{ start: number; count: number }>>(
  range: TRange,
): TRange => ({ ...range, start: range.start * TWICE, count: range.count * TWICE });

const wired = (item: SceneDrawItem): SceneDrawItem => {
  const drawn: SceneDrawItem = {
    ...withIndex(item, { name: "wire", stamp: "", build: wireIndices }),
    indexStart: item.indexStart * TWICE,
    indexCount: item.indexCount * TWICE,
  };
  if (Predicate.isUndefined(item.multiRanges)) {
    return drawn;
  }
  return { ...drawn, multiRanges: EffArray.map(doubled<DrawRangeSlice>)(item.multiRanges) };
};

const closedLoop = (item: SceneDrawItem): SceneDrawItem => {
  const from = item.indexStart;
  let until = Number.POSITIVE_INFINITY;
  if (item.hasExplicitRange) {
    until = from + item.indexCount;
  }
  const build = (indices: ArrayLike<number>): Uint32Array => {
    const open = Uint32Array.from(indices).slice(from, until);
    return Uint32Array.from([...open, ...open.slice(NOTHING, WHOLE)]);
  };
  const stamp = `${String(from)}:${String(until)}`;
  return {
    ...withIndex(item, { name: "loop", stamp, build }),
    indexStart: 0,
    indexCount: 0,
    hasExplicitRange: false,
  };
};

const asPlainDots = (item: SceneDrawItem): SceneDrawItem => {
  if (item.objectKind === "points" && item.material.kind === "points") {
    return { ...item, material: { ...item.material, kind: "line-basic" } };
  }
  return item;
};

export const shapeDraw = (item: SceneDrawItem): SceneDrawItem => {
  if (isWired(item.objectKind, item.material)) {
    return wired(item);
  }
  if (item.objectKind === "line-loop") {
    return closedLoop(item);
  }
  return asPlainDots(item);
};
