import { NOTHING, WHOLE, W_OFFSET, Y_OFFSET, Z_OFFSET } from "@effect-three/numbers";

import type { Vec4 } from "#/math/vec4.ts";
import { vec4, vec4ApplyMat4 } from "#/math/vec4.ts";

import type { Mat4Source, QuadRest } from "./mutable-types.ts";
import { readMat4, resolveQuadTuple } from "./mutable-types.ts";

/** @hime5 effect-three.math.mutable-vec4.handle */
export interface MutableVec4 {
  x: number;
  y: number;
  zz: number;
  ww: number;
  readonly set: (x: number, y: number, rest?: QuadRest) => MutableVec4;
  readonly setTuple: (values: readonly [number, number, number, number]) => MutableVec4;
  readonly setScalar: (scalar: number) => MutableVec4;
  readonly copy: (source: Vec4) => MutableVec4;
  readonly clone: () => MutableVec4;
  readonly add: (other: Vec4) => MutableVec4;
  readonly sub: (other: Vec4) => MutableVec4;
  readonly multiplyScalar: (scalar: number) => MutableVec4;
  readonly applyMatrix4: (mat: Mat4Source) => MutableVec4;
  readonly dot: (other: Vec4) => number;
  readonly length: () => number;
  readonly lengthSq: () => number;
  readonly normalize: () => MutableVec4;
  readonly lerp: (other: Vec4, alpha: number) => MutableVec4;
  readonly lerpVectors: (first: Vec4, second: Vec4, alpha: number) => MutableVec4;
  readonly equals: (other: Vec4) => boolean;
  readonly fromArray: (source: readonly number[] | Float32Array, offset?: number) => MutableVec4;
  readonly toArray: () => readonly [number, number, number, number];
  readonly toImmutable: () => Vec4;
  readonly fromImmutable: (source: Vec4) => MutableVec4;
}

class MutableVec4Impl implements MutableVec4 {
  public x: number;
  public y: number;
  public zz: number;
  public ww: number;

  public constructor(initial: Vec4) {
    this.x = initial.x;
    this.y = initial.y;
    this.zz = initial.zz;
    this.ww = initial.ww;
  }

  public set(x: number, y: number, rest: QuadRest = {}): MutableVec4 {
    return this.setTuple(resolveQuadTuple(x, y, { zz: this.zz, ww: this.ww, rest }));
  }

  public setTuple(values: readonly [number, number, number, number]): MutableVec4 {
    const [vx, vy, vz, vw] = values;
    this.x = vx;
    this.y = vy;
    this.zz = vz;
    this.ww = vw;
    return this;
  }

  public setScalar(scalar: number): MutableVec4 {
    return this.setTuple([scalar, scalar, scalar, scalar]);
  }

  public copy(source: Vec4): MutableVec4 {
    return this.setTuple([source.x, source.y, source.zz, source.ww]);
  }

  public clone(): MutableVec4 {
    return new MutableVec4Impl(this);
  }

  public add(other: Vec4): MutableVec4 {
    this.x += other.x;
    this.y += other.y;
    this.zz += other.zz;
    this.ww += other.ww;
    return this;
  }

  public sub(other: Vec4): MutableVec4 {
    this.x -= other.x;
    this.y -= other.y;
    this.zz -= other.zz;
    this.ww -= other.ww;
    return this;
  }

  public multiplyScalar(scalar: number): MutableVec4 {
    this.x *= scalar;
    this.y *= scalar;
    this.zz *= scalar;
    this.ww *= scalar;
    return this;
  }

  public applyMatrix4(mat: Mat4Source): MutableVec4 {
    return this.copy(vec4ApplyMat4(this, readMat4(mat)));
  }

  public dot(other: Vec4): number {
    return this.x * other.x + this.y * other.y + this.zz * other.zz + this.ww * other.ww;
  }

  public length(): number {
    return Math.sqrt(this.lengthSq());
  }

  public lengthSq(): number {
    return this.dot(this);
  }

  public normalize(): MutableVec4 {
    const len = this.length();
    if (len === NOTHING) {
      return this.setTuple([NOTHING, NOTHING, NOTHING, NOTHING]);
    }
    return this.multiplyScalar(WHOLE / len);
  }

  public lerp(other: Vec4, alpha: number): MutableVec4 {
    this.x += (other.x - this.x) * alpha;
    this.y += (other.y - this.y) * alpha;
    this.zz += (other.zz - this.zz) * alpha;
    this.ww += (other.ww - this.ww) * alpha;
    return this;
  }

  public lerpVectors(first: Vec4, second: Vec4, alpha: number): MutableVec4 {
    this.x = first.x + (second.x - first.x) * alpha;
    this.y = first.y + (second.y - first.y) * alpha;
    this.zz = first.zz + (second.zz - first.zz) * alpha;
    this.ww = first.ww + (second.ww - first.ww) * alpha;
    return this;
  }

  public equals(other: Vec4): boolean {
    return this.x === other.x && this.y === other.y && this.zz === other.zz && this.ww === other.ww;
  }

  public fromArray(source: readonly number[] | Float32Array, offset = NOTHING): MutableVec4 {
    return this.setTuple([
      source[offset] ?? NOTHING,
      source[offset + Y_OFFSET] ?? NOTHING,
      source[offset + Z_OFFSET] ?? NOTHING,
      source[offset + W_OFFSET] ?? WHOLE,
    ]);
  }

  public toArray(): readonly [number, number, number, number] {
    return [this.x, this.y, this.zz, this.ww];
  }

  public toImmutable(): Vec4 {
    return vec4(this.x, this.y, { zz: this.zz, ww: this.ww });
  }

  public fromImmutable(source: Vec4): MutableVec4 {
    return this.copy(source);
  }
}

export const createVec4 = (x = NOTHING, y = NOTHING, rest: QuadRest = {}): MutableVec4 =>
  new MutableVec4Impl(vec4(x, y, rest));
