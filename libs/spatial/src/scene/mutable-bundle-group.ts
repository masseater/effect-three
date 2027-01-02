import { NOTHING, STEP } from "@effect-three/numbers";

import type { MutableObject3D, ObjectCopySource, SceneNodeBaseOptions } from "#/types.ts";

import { MutableObject3DBase } from "./mutable-object.ts";

/** @hime5 effect-three.scene.bundle-group.options */
export interface BundleGroupOptions extends SceneNodeBaseOptions {
  readonly isStatic?: boolean;
}

/** @hime5 effect-three.scene.bundle-group.handle */
export interface BundleGroup extends MutableObject3D {
  readonly isBundleGroup: true;
  readonly version: number;
  isStatic: boolean;
  readonly requestUpdate: () => void;
  readonly clone: (recursive?: boolean) => BundleGroup;
}

class BundleGroupImpl extends MutableObject3DBase implements BundleGroup {
  public readonly isBundleGroup = true;
  public isStatic: boolean;
  #version: number = NOTHING;

  public constructor(options: BundleGroupOptions = {}) {
    super("group", options);
    this.isStatic = options.isStatic ?? true;
  }

  public get version(): number {
    return this.#version;
  }

  public requestUpdate(): void {
    this.#version += STEP;
  }

  public override copy(source: ObjectCopySource, recursive = true): this {
    super.copy(source, recursive);
    if (source instanceof BundleGroupImpl) {
      this.isStatic = source.isStatic;
    }
    return this;
  }

  public override clone(recursive = true): BundleGroup {
    return new BundleGroupImpl().copy(this, recursive);
  }
}

export const createBundleGroup = (options: BundleGroupOptions = {}): BundleGroup =>
  new BundleGroupImpl(options);
