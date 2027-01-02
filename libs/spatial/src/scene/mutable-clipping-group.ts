import type { frustumFromProjection } from "@effect-three/math/math";

import type { MutableObject3D, ObjectCopySource, SceneNodeBaseOptions } from "#/types.ts";

import { MutableObject3DBase } from "./mutable-object.ts";

type ClippingPlane = ReturnType<typeof frustumFromProjection>[number];

/** @hime5 effect-three.scene.clipping-group.options */
export interface ClippingGroupOptions extends SceneNodeBaseOptions {
  readonly clippingPlanes?: readonly ClippingPlane[];
  readonly enabled?: boolean;
  readonly clipIntersection?: boolean;
  readonly clipShadows?: boolean;
}

/** @hime5 effect-three.scene.clipping-group.handle */
export interface ClippingGroup extends MutableObject3D {
  readonly isClippingGroup: true;
  clippingPlanes: readonly ClippingPlane[];
  enabled: boolean;
  clipIntersection: boolean;
  clipShadows: boolean;
  readonly clone: (recursive?: boolean) => ClippingGroup;
}

class ClippingGroupImpl extends MutableObject3DBase implements ClippingGroup {
  public readonly isClippingGroup = true;
  public clippingPlanes: readonly ClippingPlane[];
  public enabled: boolean;
  public clipIntersection: boolean;
  public clipShadows: boolean;

  public constructor(options: ClippingGroupOptions = {}) {
    super("group", options);
    this.clippingPlanes = options.clippingPlanes ?? [];
    this.enabled = options.enabled ?? true;
    this.clipIntersection = options.clipIntersection ?? false;
    this.clipShadows = options.clipShadows ?? false;
  }

  public override copy(source: ObjectCopySource, recursive = true): this {
    super.copy(source, recursive);
    if (source instanceof ClippingGroupImpl) {
      this.clippingPlanes = source.clippingPlanes;
      this.enabled = source.enabled;
      this.clipIntersection = source.clipIntersection;
      this.clipShadows = source.clipShadows;
    }
    return this;
  }

  public override clone(recursive = true): ClippingGroup {
    return new ClippingGroupImpl().copy(this, recursive);
  }
}

export const createClippingGroup = (options: ClippingGroupOptions = {}): ClippingGroup =>
  new ClippingGroupImpl(options);
