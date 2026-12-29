import { ZERO } from "@effect-three/core/numbers";
import { Predicate } from "effect";

import type { EulerOrder, Quat } from "#/types.ts";

import type { Euler } from "./rotation.ts";
import { euler, eulerFromQuat } from "./rotation.ts";

/** @hime5 effect-three.math.mutable-euler.rest */
export interface EulerRest {
  readonly zz?: number;
  readonly order?: EulerOrder;
}

/** @hime5 effect-three.math.mutable-euler.handle */
export interface MutableEuler {
  x: number;
  y: number;
  zz: number;
  order: EulerOrder;
  readonly set: (x: number, y: number, rest?: EulerRest) => MutableEuler;
  readonly copy: (source: Euler) => MutableEuler;
  readonly clone: () => MutableEuler;
  readonly setFromQuaternion: (rotation: Quat, order?: EulerOrder) => MutableEuler;
  readonly equals: (other: Euler) => boolean;
  readonly toImmutable: () => Euler;
  readonly fromImmutable: (source: Euler) => MutableEuler;
}

class MutableEulerImpl implements MutableEuler {
  public x: number;
  public y: number;
  public zz: number;
  public order: EulerOrder;

  public constructor(initial: Euler) {
    this.x = initial.x;
    this.y = initial.y;
    this.zz = initial.zz;
    this.order = initial.order;
  }

  public set(x: number, y: number, rest: EulerRest = {}): MutableEuler {
    this.x = x;
    this.y = y;
    if (Predicate.isNotUndefined(rest.zz)) {
      this.zz = rest.zz;
    }
    if (Predicate.isNotUndefined(rest.order)) {
      this.order = rest.order;
    }
    return this;
  }

  public copy(source: Euler): MutableEuler {
    this.x = source.x;
    this.y = source.y;
    this.zz = source.zz;
    this.order = source.order;
    return this;
  }

  public clone(): MutableEuler {
    return new MutableEulerImpl(this);
  }

  public setFromQuaternion(rotation: Quat, order?: EulerOrder): MutableEuler {
    const resolved = order ?? this.order;
    return this.copy(eulerFromQuat(rotation, resolved));
  }

  public equals(other: Euler): boolean {
    return (
      this.x === other.x && this.y === other.y && this.zz === other.zz && this.order === other.order
    );
  }

  public toImmutable(): Euler {
    return euler(this.x, this.y, { zz: this.zz, order: this.order });
  }

  public fromImmutable(source: Euler): MutableEuler {
    return this.copy(source);
  }
}

export const createEuler = (x = ZERO, y = ZERO, rest: EulerRest = {}): MutableEuler =>
  new MutableEulerImpl(euler(x, y, rest));
