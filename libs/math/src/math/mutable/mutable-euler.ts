import { NOTHING } from "@effect-three/numbers";

import type { EulerOrder, Quat } from "#/math/contract.ts";
import type { Euler } from "#/math/rotation.ts";
import { euler, eulerFromQuat } from "#/math/rotation.ts";

import { WatchedAngles } from "./watched-angles.ts";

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
  readonly onChange: (listener: () => void) => MutableEuler;
}

class MutableEulerImpl extends WatchedAngles implements MutableEuler {
  #order: EulerOrder;

  public constructor(initial: Euler) {
    super(initial);
    this.#order = initial.order;
  }

  public get order(): EulerOrder {
    return this.#order;
  }

  public set order(value: EulerOrder) {
    this.#order = value;
    this.emit();
  }

  public onChange(listener: () => void): MutableEuler {
    this.listen(listener);
    return this;
  }

  public set(x: number, y: number, rest: EulerRest = {}): MutableEuler {
    this.#order = rest.order ?? this.#order;
    this.write({ x, y, zz: rest.zz ?? this.zz });
    return this;
  }

  public copy(source: Euler): MutableEuler {
    this.#order = source.order;
    this.write(source);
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

export const createEuler = (x = NOTHING, y = NOTHING, rest: EulerRest = {}): MutableEuler =>
  new MutableEulerImpl(euler(x, y, rest));
