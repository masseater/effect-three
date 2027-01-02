import { Array as EffArray, Option } from "effect";

import { Partition } from "./partition.ts";
import { createPropertyBinding } from "./property-binding.ts";
import type { PropertyBinding } from "./property-binding.ts";

/** @hime5 effect-three.runtime.object-group.stats */
interface GroupStats {
  readonly objects: Readonly<{ total: number; inUse: number }>;
  readonly bindingsPerObject: number;
}

export class AnimationObjectGroup {
  readonly #objects = new Partition<object>();
  readonly #bindings = new Map<string, Map<object, PropertyBinding>>();

  public constructor(objects: readonly object[]) {
    this.add(...objects);
  }

  public get stats(): GroupStats {
    return {
      objects: {
        total: this.#objects.size,
        inUse: this.#objects.size - this.#objects.boundary,
      },
      bindingsPerObject: this.#bindings.size,
    };
  }

  public add(...objects: readonly object[]): void {
    for (const object of objects) {
      if (!this.#objects.has(object)) {
        this.#objects.append(object);
      } else if (this.#objects.isFront(object)) {
        this.#objects.moveToBack(object);
      }
    }
  }

  public remove(...objects: readonly object[]): void {
    for (const object of objects) {
      if (this.#objects.has(object) && !this.#objects.isFront(object)) {
        this.#objects.moveToFront(object);
      }
    }
  }

  public uncache(...objects: readonly object[]): void {
    for (const object of objects) {
      if (this.#objects.has(object)) {
        this.#objects.remove(object);
        for (const known of this.#bindings.values()) {
          known.delete(object);
        }
      }
    }
  }

  #bindingsFor(path: string): readonly PropertyBinding[] {
    const known = this.#bindings.getOrInsertComputed(
      path,
      () => new Map<object, PropertyBinding>(),
    );
    return EffArray.map((object: object) =>
      known.getOrInsertComputed(object, () => createPropertyBinding(object, path)),
    )(this.#objects.items.slice(this.#objects.boundary));
  }

  public bindPath(path: string): PropertyBinding {
    this.#bindingsFor(path);
    const each = (visit: (binding: PropertyBinding) => void): void => {
      for (const binding of this.#bindingsFor(path)) {
        visit(binding);
      }
    };
    return {
      path,
      rootNode: this,
      getValue: () =>
        Option.match(EffArray.head(this.#bindingsFor(path)), {
          onNone: () => [],
          onSome: (binding) => binding.getValue(),
        }),
      setValue: (values): void => {
        each((binding) => {
          binding.setValue(values);
        });
      },
      bind: (): void => {
        each((binding) => {
          binding.bind();
        });
      },
      unbind: (): void => {
        each((binding) => {
          binding.unbind();
        });
      },
    };
  }
}

export const createAnimationObjectGroup = (...objects: readonly object[]): AnimationObjectGroup =>
  new AnimationObjectGroup(objects);

export const bindProperty = (root: object, path: string): PropertyBinding => {
  if (root instanceof AnimationObjectGroup) {
    return root.bindPath(path);
  }
  return createPropertyBinding(root, path);
};
