import { Array as EffArray, Option, Predicate, pipe } from "effect";

import {
  indexOfNamed,
  isSafeKey,
  readField,
  readList,
  readObject,
  readSlots,
  resolveKey,
  slotsOf,
  writeSlots,
} from "./property-access.ts";
import type { BoundValue, PropertySlots } from "./property-access.ts";
import { parseTrackPath } from "./track-path.ts";
import type { TrackPath } from "./track-path.ts";

/** @hime5 effect-three.runtime.property-binding.handle */
export interface PropertyBinding {
  readonly path: string;
  readonly rootNode: object;
  readonly getValue: () => readonly BoundValue[];
  readonly setValue: (values: readonly BoundValue[]) => void;
  readonly bind: () => void;
  readonly unbind: () => void;
}

/** @hime5 effect-three.runtime.property-binding.target */
interface BindingTarget {
  readonly owner: object;
  readonly slots: PropertySlots;
}

const isNamed = (node: object, name: string): boolean =>
  Option.contains(readField(node, "name"), name);

const findDescendant = (node: object, name: string): Option.Option<object> => {
  for (const child of pipe(
    readList(node, "children"),
    EffArray.filter(Predicate.isObjectKeyword),
  )) {
    if (isNamed(child, name)) {
      return Option.some(child);
    }
    const found = findDescendant(child, name);
    if (Option.isSome(found)) {
      return found;
    }
  }
  return Option.none();
};

const bonesOf = (node: object): readonly unknown[] =>
  pipe(
    readObject(node, "skeleton"),
    Option.map((skeleton) => readList(skeleton, "bones")),
    Option.getOrElse(() => []),
  );

export const findNode = (root: object, nodeName: string): Option.Option<object> => {
  if (nodeName === "" || nodeName === "." || isNamed(root, nodeName)) {
    return Option.some(root);
  }
  return pipe(
    bonesOf(root),
    EffArray.filter(Predicate.isObjectKeyword),
    EffArray.findFirst((bone) => isNamed(bone, nodeName)),
    Option.orElse(() => findDescendant(root, nodeName)),
  );
};

const mapOf = (node: object): Option.Option<object> =>
  pipe(
    readObject(node, "map"),
    Option.orElse(() =>
      pipe(
        readObject(node, "material"),
        Option.flatMap((material) => readObject(material, "map")),
      ),
    ),
  );

const subObjectOf = (node: object, name: string): Option.Option<object> => {
  if (name === "") {
    return Option.some(node);
  }
  if (name === "materials") {
    return pipe(
      readObject(node, "material"),
      Option.flatMap((material) => readObject(material, "materials")),
    );
  }
  if (name === "bones") {
    return pipe(
      readObject(node, "skeleton"),
      Option.flatMap((skeleton) => readObject(skeleton, "bones")),
    );
  }
  if (name === "map") {
    return mapOf(node);
  }
  return readObject(node, name);
};

const elementOf = (target: object, path: TrackPath): Option.Option<object> => {
  if (path.part === "" || path.partIndex === "") {
    return Option.some(target);
  }
  if (path.part === "bones" && EffArray.isArray(target)) {
    return readObject(target, indexOfNamed(target, path.partIndex));
  }
  return readObject(target, path.partIndex);
};

const morphIndex = (owner: object, name: string): string =>
  pipe(
    readObject(owner, "morphTargetDictionary"),
    Option.flatMap((dictionary) => readField(dictionary, name)),
    Option.match({ onNone: () => name, onSome: String }),
  );

const elementSlots = (owner: object, path: TrackPath): Option.Option<PropertySlots> => {
  let { index } = path;
  if (path.property === "morphTargetInfluences") {
    index = morphIndex(owner, index);
  }
  return pipe(
    readObject(owner, path.property),
    Option.flatMap((list) =>
      pipe(
        resolveKey(list, index),
        Option.map((key) => ({ owner: list, keys: [key] })),
      ),
    ),
  );
};

const propertySlots = (owner: object, path: TrackPath): Option.Option<PropertySlots> => {
  if (path.index !== "") {
    return elementSlots(owner, path);
  }
  return pipe(
    resolveKey(owner, path.property),
    Option.map((key) => slotsOf(owner, key)),
  );
};

const resolveTarget = (root: object, path: TrackPath): Option.Option<BindingTarget> => {
  const names = [path.part, path.partIndex, path.property, path.index];
  if (!pipe(names, EffArray.every(isSafeKey))) {
    return Option.none();
  }
  return pipe(
    findNode(root, path.node),
    Option.flatMap((node) => subObjectOf(node, path.part)),
    Option.flatMap((target) => elementOf(target, path)),
    Option.flatMap((owner) =>
      pipe(
        propertySlots(owner, path),
        Option.map((slots) => ({ owner, slots })),
      ),
    ),
  );
};

const markChanged = (owner: object): object => {
  if (Predicate.hasProperty(owner, "blending") && Predicate.hasProperty(owner, "needsUpdate")) {
    Object.assign(owner, { needsUpdate: true });
  }
  if (Predicate.hasProperty(owner, "isObject3D")) {
    Object.assign(owner, { matrixWorldNeedsUpdate: true });
  }
  return owner;
};

export const createPropertyBinding = (rootNode: object, path: string): PropertyBinding => {
  const parsed = parseTrackPath(path);
  let isResolved = false;
  let target = Option.none<BindingTarget>();
  const bind = (): void => {
    isResolved = true;
    target = pipe(
      parsed,
      Option.flatMap((trackPath) => resolveTarget(rootNode, trackPath)),
    );
  };
  const ensureBound = (): typeof target => {
    if (!isResolved) {
      bind();
    }
    return target;
  };
  return {
    path,
    rootNode,
    bind,
    unbind: (): void => {
      isResolved = false;
    },
    getValue: () =>
      Option.match(ensureBound(), { onNone: () => [], onSome: ({ slots }) => readSlots(slots) }),
    setValue: (values): void => {
      const bound = ensureBound();
      if (Option.isSome(bound)) {
        writeSlots(bound.value.slots, values);
        markChanged(bound.value.owner);
      }
    },
  };
};
