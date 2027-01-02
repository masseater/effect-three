import { NOTHING } from "@effect-three/numbers";

import { plane, planeDistanceToPoint } from "#/math/bounds.ts";
import type { DepthMode } from "#/math/contract.ts";
import {
  frustumFromProjection,
  frustumIntersectsBox,
  frustumIntersectsSphere,
} from "#/math/coords.ts";
import type { Box3, Frustum, Sphere, Vec3 } from "#/types.ts";

import type { Mat4Source } from "./mutable-types.ts";
import { readMat4 } from "./mutable-types.ts";

/** @hime5 effect-three.math.mutable-frustum.source */
export type FrustumSource = Frustum | Readonly<{ planes: Frustum }>;

/** @hime5 effect-three.math.mutable-frustum.handle */
export interface MutableFrustum {
  readonly planes: Frustum;
  readonly setFromProjectionMatrix: (
    mat: Mat4Source,
    depthMode?: DepthMode,
    reversedDepth?: boolean,
  ) => MutableFrustum;
  readonly intersectsSphere: (target: Sphere) => boolean;
  readonly intersectsBox: (target: Box3) => boolean;
  readonly containsPoint: (point: Vec3) => boolean;
  readonly copy: (source: FrustumSource) => MutableFrustum;
  readonly clone: () => MutableFrustum;
  readonly toImmutable: () => Frustum;
}

const emptyFrustum = (): Frustum => [plane(), plane(), plane(), plane(), plane(), plane()];

class MutableFrustumImpl implements MutableFrustum {
  #planes: Frustum;

  public constructor() {
    this.#planes = emptyFrustum();
  }

  public get planes(): Frustum {
    return this.#planes;
  }

  public setFromProjectionMatrix(
    mat: Mat4Source,
    depthMode: DepthMode = "webgl-neg-one-to-one",
    reversedDepth = false,
  ): MutableFrustum {
    this.#planes = frustumFromProjection(readMat4(mat), depthMode, reversedDepth);
    return this;
  }

  public intersectsSphere(target: Sphere): boolean {
    return frustumIntersectsSphere(this.#planes, target);
  }

  public intersectsBox(target: Box3): boolean {
    return frustumIntersectsBox(this.#planes, target);
  }

  public containsPoint(point: Vec3): boolean {
    for (const side of this.#planes) {
      if (planeDistanceToPoint(side, point) < NOTHING) {
        return false;
      }
    }
    return true;
  }

  public copy(source: FrustumSource): MutableFrustum {
    if ("planes" in source) {
      this.#planes = [...source.planes];
      return this;
    }
    this.#planes = [...source];
    return this;
  }

  public clone(): MutableFrustum {
    return new MutableFrustumImpl().copy(this);
  }

  public toImmutable(): Frustum {
    return this.#planes;
  }
}

export const createFrustum = (): MutableFrustum => new MutableFrustumImpl();
