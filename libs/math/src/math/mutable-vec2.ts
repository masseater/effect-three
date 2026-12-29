import { ONE, ZERO } from "@effect-three/core/numbers";

import type { Vec2 } from "#/types.ts";

import { vec2 } from "./vec2.ts";

/** @hime5 effect-three.math.mutable-vec2.handle */
export interface MutableVec2 {
  x: number;
  y: number;
  width: number;
  height: number;
  readonly set: (x: number, y: number) => MutableVec2;
  readonly setScalar: (scalar: number) => MutableVec2;
  readonly copy: (source: Vec2) => MutableVec2;
  readonly clone: () => MutableVec2;
  readonly add: (other: Vec2) => MutableVec2;
  readonly sub: (other: Vec2) => MutableVec2;
  readonly multiplyScalar: (scalar: number) => MutableVec2;
  readonly divideScalar: (scalar: number) => MutableVec2;
  readonly floor: () => MutableVec2;
  readonly negate: () => MutableVec2;
  readonly normalize: () => MutableVec2;
  readonly length: () => number;
  readonly lengthSq: () => number;
  readonly distanceTo: (other: Vec2) => number;
  readonly dot: (other: Vec2) => number;
  readonly lerp: (other: Vec2, alpha: number) => MutableVec2;
  readonly equals: (other: Vec2) => boolean;
  readonly fromArray: (source: readonly number[] | Float32Array, offset?: number) => MutableVec2;
  readonly toArray: () => readonly [number, number];
  readonly toImmutable: () => Vec2;
  readonly fromImmutable: (source: Vec2) => MutableVec2;
}

class MutableVec2Impl implements MutableVec2 {
  public x: number;
  public y: number;

  public constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }

  public get width(): number {
    return this.x;
  }

  public set width(value: number) {
    this.x = value;
  }

  public get height(): number {
    return this.y;
  }

  public set height(value: number) {
    this.y = value;
  }

  public set(x: number, y: number): MutableVec2 {
    this.x = x;
    this.y = y;
    return this;
  }

  public setScalar(scalar: number): MutableVec2 {
    this.x = scalar;
    this.y = scalar;
    return this;
  }

  public copy(source: Vec2): MutableVec2 {
    this.x = source.x;
    this.y = source.y;
    return this;
  }

  public clone(): MutableVec2 {
    return new MutableVec2Impl(this.x, this.y);
  }

  public add(other: Vec2): MutableVec2 {
    this.x += other.x;
    this.y += other.y;
    return this;
  }

  public sub(other: Vec2): MutableVec2 {
    this.x -= other.x;
    this.y -= other.y;
    return this;
  }

  public multiplyScalar(scalar: number): MutableVec2 {
    this.x *= scalar;
    this.y *= scalar;
    return this;
  }

  public divideScalar(scalar: number): MutableVec2 {
    if (scalar === ZERO) {
      return this.setScalar(ZERO);
    }
    return this.multiplyScalar(ONE / scalar);
  }

  public floor(): MutableVec2 {
    this.x = Math.floor(this.x);
    this.y = Math.floor(this.y);
    return this;
  }

  public negate(): MutableVec2 {
    this.x = -this.x;
    this.y = -this.y;
    return this;
  }

  public normalize(): MutableVec2 {
    const len = this.length();
    if (len === ZERO) {
      return this.set(ZERO, ZERO);
    }
    return this.multiplyScalar(ONE / len);
  }

  public length(): number {
    return Math.hypot(this.x, this.y);
  }

  public lengthSq(): number {
    return this.x * this.x + this.y * this.y;
  }

  public distanceTo(other: Vec2): number {
    return Math.hypot(this.x - other.x, this.y - other.y);
  }

  public dot(other: Vec2): number {
    return this.x * other.x + this.y * other.y;
  }

  public lerp(other: Vec2, alpha: number): MutableVec2 {
    this.x += (other.x - this.x) * alpha;
    this.y += (other.y - this.y) * alpha;
    return this;
  }

  public equals(other: Vec2): boolean {
    return this.x === other.x && this.y === other.y;
  }

  public fromArray(source: readonly number[] | Float32Array, offset = ZERO): MutableVec2 {
    this.x = source[offset] ?? ZERO;
    this.y = source[offset + ONE] ?? ZERO;
    return this;
  }

  public toArray(): readonly [number, number] {
    return [this.x, this.y];
  }

  public toImmutable(): Vec2 {
    return vec2(this.x, this.y);
  }

  public fromImmutable(source: Vec2): MutableVec2 {
    return this.copy(source);
  }
}

export const createVec2 = (x = ZERO, y = ZERO): MutableVec2 => new MutableVec2Impl(x, y);
