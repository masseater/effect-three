import { NOTHING, TWICE, WHOLE } from "@effect-three/numbers";

import type { Quat } from "#/math/contract.ts";
import { quatFromRotationMatrix } from "#/math/extra.ts";
import type { Euler } from "#/math/rotation.ts";
import {
  quat,
  quatConjugate,
  quatDot,
  quatEquals,
  quatFromArray,
  quatFromAxisAngle,
  quatFromEuler,
  quatFromUnitVectors,
  quatInvert,
  quatLength,
  quatLengthSq,
  quatMultiply,
  quatNormalize,
  quatSlerp,
} from "#/math/rotation.ts";
import { clamp } from "#/math/utils.ts";
import type { Vec3 } from "#/types.ts";

import type { Mat4Source, QuadRest } from "./mutable-types.ts";
import { readMat4, resolveQuadTuple } from "./mutable-types.ts";
import { WatchedAngles } from "./watched-angles.ts";

/** @hime5 effect-three.math.mutable-quat.handle */
export interface MutableQuat {
  x: number;
  y: number;
  zz: number;
  ww: number;
  readonly identity: () => MutableQuat;
  readonly set: (x: number, y: number, rest?: QuadRest) => MutableQuat;
  readonly setTuple: (values: readonly [number, number, number, number]) => MutableQuat;
  readonly copy: (source: Quat) => MutableQuat;
  readonly clone: () => MutableQuat;
  readonly equals: (other: Quat) => boolean;
  readonly conjugate: () => MutableQuat;
  readonly invert: () => MutableQuat;
  readonly dot: (other: Quat) => number;
  readonly angleTo: (other: Quat) => number;
  readonly length: () => number;
  readonly lengthSq: () => number;
  readonly normalize: () => MutableQuat;
  readonly multiply: (other: Quat) => MutableQuat;
  readonly premultiply: (other: Quat) => MutableQuat;
  readonly multiplyQuaternions: (first: Quat, second: Quat) => MutableQuat;
  readonly slerp: (other: Quat, alpha: number) => MutableQuat;
  readonly setFromAxisAngle: (axis: Vec3, angle: number) => MutableQuat;
  readonly setFromEuler: (angles: Euler) => MutableQuat;
  readonly setFromRotationMatrix: (mat: Mat4Source) => MutableQuat;
  readonly setFromUnitVectors: (from: Vec3, to: Vec3) => MutableQuat;
  readonly fromArray: (source: readonly number[] | Float32Array, offset?: number) => MutableQuat;
  readonly toArray: () => readonly [number, number, number, number];
  readonly toImmutable: () => Quat;
  readonly fromImmutable: (source: Quat) => MutableQuat;
  readonly onChange: (listener: () => void) => MutableQuat;
}

class MutableQuatImpl extends WatchedAngles implements MutableQuat {
  #ww: number;

  public constructor(initial: Quat) {
    super(initial);
    this.#ww = initial.ww;
  }

  public get ww(): number {
    return this.#ww;
  }

  public set ww(value: number) {
    this.#ww = value;
    this.emit();
  }

  public onChange(listener: () => void): MutableQuat {
    this.listen(listener);
    return this;
  }

  public identity(): MutableQuat {
    return this.setTuple([NOTHING, NOTHING, NOTHING, WHOLE]);
  }

  public set(x: number, y: number, rest: QuadRest = {}): MutableQuat {
    return this.setTuple(resolveQuadTuple(x, y, { zz: this.zz, ww: this.ww, rest }));
  }

  public setTuple(values: readonly [number, number, number, number]): MutableQuat {
    const [qx, qy, qz, qw] = values;
    this.#ww = qw;
    this.write({ x: qx, y: qy, zz: qz });
    return this;
  }

  public copy(source: Quat): MutableQuat {
    return this.setTuple([source.x, source.y, source.zz, source.ww]);
  }

  public clone(): MutableQuat {
    return new MutableQuatImpl(this);
  }

  public equals(other: Quat): boolean {
    return quatEquals(this, other);
  }

  public conjugate(): MutableQuat {
    return this.copy(quatConjugate(this));
  }

  public invert(): MutableQuat {
    return this.copy(quatInvert(this));
  }

  public dot(other: Quat): number {
    return quatDot(this, other);
  }

  public angleTo(other: Quat): number {
    const absDot = Math.abs(quatDot(this, other));
    return TWICE * Math.acos(clamp(absDot, NOTHING, WHOLE));
  }

  public length(): number {
    return quatLength(this);
  }

  public lengthSq(): number {
    return quatLengthSq(this);
  }

  public normalize(): MutableQuat {
    return this.copy(quatNormalize(this));
  }

  public multiply(other: Quat): MutableQuat {
    return this.copy(quatMultiply(this, other));
  }

  public premultiply(other: Quat): MutableQuat {
    return this.copy(quatMultiply(other, this));
  }

  public multiplyQuaternions(first: Quat, second: Quat): MutableQuat {
    return this.copy(quatMultiply(first, second));
  }

  public slerp(other: Quat, alpha: number): MutableQuat {
    return this.copy(quatSlerp(this, other, alpha));
  }

  public setFromAxisAngle(axis: Vec3, angle: number): MutableQuat {
    return this.copy(quatFromAxisAngle(axis, angle));
  }

  public setFromEuler(angles: Euler): MutableQuat {
    return this.copy(quatFromEuler(angles));
  }

  public setFromRotationMatrix(mat: Mat4Source): MutableQuat {
    return this.copy(quatFromRotationMatrix(readMat4(mat)));
  }

  public setFromUnitVectors(from: Vec3, to: Vec3): MutableQuat {
    return this.copy(quatFromUnitVectors(from, to));
  }

  public fromArray(source: readonly number[] | Float32Array, offset = NOTHING): MutableQuat {
    return this.copy(quatFromArray(source, offset));
  }

  public toArray(): readonly [number, number, number, number] {
    return [this.x, this.y, this.zz, this.ww];
  }

  public toImmutable(): Quat {
    return quat(this.x, this.y, { zz: this.zz, ww: this.ww });
  }

  public fromImmutable(source: Quat): MutableQuat {
    return this.copy(source);
  }
}

export const createQuat = (x = NOTHING, y = NOTHING, rest: QuadRest = {}): MutableQuat =>
  new MutableQuatImpl(quat(x, y, rest));
