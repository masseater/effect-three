import { Array as EffArray, Option, Predicate, pipe } from "effect";

/** @hime5 effect-three.runtime.property-access.aliases */
const ALIASES: readonly (readonly [string, string])[] = [
  ["z", "zz"],
  ["w", "ww"],
  ["r", "red"],
  ["g", "green"],
  ["b", "blue"],
];

/** @hime5 effect-three.runtime.property-access.unsafe */
const UNSAFE: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

/** @hime5 effect-three.runtime.property-access.components */
const COMPONENTS: readonly (readonly string[])[] = [
  ["red", "green", "blue"],
  ["x", "y", "zz", "ww"],
  ["x", "y", "zz"],
  ["x", "y"],
];

/** @hime5 effect-three.runtime.property-access.bound-value */
export type BoundValue = number | string | boolean;

export const isSafeKey = (key: string): boolean => !UNSAFE.has(key);

export const resolveKey = (target: object, key: string): Option.Option<string> => {
  const aliases = pipe(
    ALIASES,
    EffArray.filter(([name]) => name === key),
  );
  return pipe(
    [key, ...EffArray.map(([, alias]: readonly [string, string]) => alias)(aliases)],
    EffArray.findFirst(
      (candidate) =>
        isSafeKey(candidate) &&
        Predicate.hasProperty(target, candidate) &&
        Predicate.isNotUndefined(target[candidate]),
    ),
  );
};

const rawValue = (target: object, key: string): unknown => {
  if (Predicate.hasProperty(target, key)) {
    return target[key];
  }
  return Option.none();
};

const readKey = (target: object, key: string): Option.Option<unknown> => {
  const value = rawValue(target, key);
  if (Option.isOption(value)) {
    return value;
  }
  return Option.fromUndefinedOr(value);
};

export const readField = (target: object, key: string): Option.Option<unknown> =>
  pipe(
    resolveKey(target, key),
    Option.flatMap((found) => readKey(target, found)),
  );

export const readObject = (target: object, key: string): Option.Option<object> =>
  pipe(readField(target, key), Option.filter(Predicate.isObjectKeyword));

export const readList = (target: object, key: string): readonly unknown[] =>
  pipe(
    readField(target, key),
    Option.filter((value): value is readonly unknown[] => EffArray.isArray(value)),
    Option.getOrElse((): readonly unknown[] => []),
  );

const readValue = (target: object, key: string): BoundValue => {
  const value = rawValue(target, key);
  if (Predicate.isNumber(value) || Predicate.isString(value) || Predicate.isBoolean(value)) {
    return value;
  }
  return Number.NaN;
};

const writeValue = (target: object, key: string, value: BoundValue): object => {
  if (Predicate.isBoolean(rawValue(target, key))) {
    Object.assign(target, { [key]: Boolean(value) });
    return target;
  }
  Object.assign(target, { [key]: value });
  return target;
};

/** @hime5 effect-three.runtime.property-access.slots */
export interface PropertySlots {
  readonly owner: object;
  readonly keys: readonly string[];
}

export const readSlots = ({ owner, keys }: PropertySlots): readonly BoundValue[] =>
  EffArray.map((key: string) => readValue(owner, key))(keys);

export const writeSlots = ({ owner, keys }: PropertySlots, values: readonly BoundValue[]): void => {
  for (const [index, key] of keys.entries()) {
    const value = values[index];
    if (Predicate.isNotUndefined(value)) {
      writeValue(owner, key, value);
    }
  }
};

export const slotsOf = (owner: object, key: string): PropertySlots => {
  const value = rawValue(owner, key);
  if (!Predicate.isObjectKeyword(value)) {
    return { owner, keys: [key] };
  }
  if (EffArray.isArray(value)) {
    return { owner: value, keys: EffArray.map(String)([...value.keys()]) };
  }
  const components = EffArray.findFirst(COMPONENTS, (names) =>
    pipe(
      names,
      EffArray.every((name) => Predicate.hasProperty(value, name)),
    ),
  );
  return Option.match(components, {
    onNone: () => ({ owner, keys: [key] }),
    onSome: (keys) => ({ owner: value, keys }),
  });
};

export const indexOfNamed = (items: readonly unknown[], name: string): string => {
  const index = EffArray.findFirstIndex(
    items,
    (item) => Predicate.hasProperty(item, "name") && item.name === name,
  );
  return Option.match(index, { onNone: () => name, onSome: String });
};
