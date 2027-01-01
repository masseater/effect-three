import { ONE, SIX, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { Array as EffArray, Option, Predicate, Record as EffRecord } from "effect";

import type { BufferGeometry, MaterialDescriptor } from "#/types.ts";

import type { DrawRangeSlice, SceneDrawItem } from "./scene-collect-helpers.ts";
import { readAttrVersion } from "./vertex-layout.ts";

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
    onNone: () => ZERO,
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
    itemSize: ONE,
    normalized: false,
    count: array.length,
    usage: "static-draw",
    stepMode: "vertex",
    dynamic: false,
  });

const stampOf = (geometry: BufferGeometry, recipe: IndexRecipe): string => {
  const version = Option.match(geometry.index, { onNone: () => ZERO, onSome: readAttrVersion });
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
  const edges = new Uint32Array(Math.floor(indices.length / THREE) * SIX);
  for (let edge = ZERO; edge < edges.length / TWO; edge += ONE) {
    const corner = edge % THREE;
    const first = edge - corner;
    edges[edge * TWO] = indices[edge] ?? ZERO;
    edges[edge * TWO + ONE] = indices[first + ((corner + ONE) % THREE)] ?? ZERO;
  }
  return edges;
};

const doubled = <TRange extends Readonly<{ start: number; count: number }>>(
  range: TRange,
): TRange => ({ ...range, start: range.start * TWO, count: range.count * TWO });

const wired = (item: SceneDrawItem): SceneDrawItem => {
  const drawn: SceneDrawItem = {
    ...withIndex(item, { name: "wire", stamp: "", build: wireIndices }),
    indexStart: item.indexStart * TWO,
    indexCount: item.indexCount * TWO,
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
    return Uint32Array.from([...open, ...open.slice(ZERO, ONE)]);
  };
  const stamp = `${String(from)}:${String(until)}`;
  return {
    ...withIndex(item, { name: "loop", stamp, build }),
    indexStart: ZERO,
    indexCount: ZERO,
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
