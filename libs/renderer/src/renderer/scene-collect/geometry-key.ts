import { Array as EffArray, Option, Predicate, Record as EffRecord, pipe } from "effect";

/** @hime5 effect-three.renderer.geometry-key.known */
interface KnownShape {
  readonly parts: readonly unknown[];
  readonly key: object;
}

/** @hime5 effect-three.renderer.geometry-key.shapes */
const SHAPES = new WeakMap<object, KnownShape>();

const indexParts = (index: unknown): readonly unknown[] => {
  if (Option.isOption(index)) {
    return Option.toArray(index);
  }
  return [];
};

const attributeParts = (attributes: unknown): readonly unknown[] => {
  if (Predicate.isObject(attributes)) {
    return EffArray.flatten(EffRecord.toEntries(attributes));
  }
  return [];
};

const isSameShape = (left: readonly unknown[], right: readonly unknown[]): boolean =>
  left.length === right.length &&
  pipe(
    left,
    EffArray.every((part, at) => part === right[at]),
  );

export const geometryKeyOf = (geometry: Readonly<Record<string, unknown>>): object => {
  const parts = [...indexParts(geometry["index"]), ...attributeParts(geometry["attributes"])];
  const known = Option.fromUndefinedOr(SHAPES.get(geometry));
  if (Option.isSome(known) && isSameShape(known.value.parts, parts)) {
    return known.value.key;
  }
  const key = {};
  SHAPES.set(geometry, { parts, key });
  return key;
};
