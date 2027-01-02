import { MIDPOINT } from "@effect-three/numbers";

import type { Box2 } from "#/math/bounds.ts";
import {
  box2Center,
  box2ContainsBox,
  box2Empty,
  box2ExpandByPoint,
  box2FromPoints,
  box2IsEmpty,
  box2Size,
} from "#/math/bounds.ts";
import {
  vec2,
  vec2Add,
  vec2Distance,
  vec2Equals,
  vec2Max,
  vec2Min,
  vec2Scale,
  vec2Sub,
} from "#/math/vec2.ts";
import type { Vec2 } from "#/types.ts";

import { createVec2 } from "./mutable-vec2.ts";

/** @hime5 effect-three.math.mutable-box2.handle */
interface MutableBox2 {
  readonly min: ReturnType<typeof createVec2>;
  readonly max: ReturnType<typeof createVec2>;
  readonly set: (min: Vec2, max: Vec2) => MutableBox2;
  readonly setFromPoints: (points: readonly Vec2[]) => MutableBox2;
  readonly setFromCenterAndSize: (center: Vec2, size: Vec2) => MutableBox2;
  readonly makeEmpty: () => MutableBox2;
  readonly isEmpty: () => boolean;
  readonly getCenter: () => Vec2;
  readonly getSize: () => Vec2;
  readonly expandByPoint: (point: Vec2) => MutableBox2;
  readonly expandByVector: (vector: Vec2) => MutableBox2;
  readonly expandByScalar: (scalar: number) => MutableBox2;
  readonly containsPoint: (point: Vec2) => boolean;
  readonly containsBox: (other: Box2) => boolean;
  readonly getParameter: (point: Vec2) => Vec2;
  readonly intersectsBox: (other: Box2) => boolean;
  readonly clampPoint: (point: Vec2) => Vec2;
  readonly distanceToPoint: (point: Vec2) => number;
  readonly intersect: (other: Box2) => MutableBox2;
  readonly union: (other: Box2) => MutableBox2;
  readonly translate: (offset: Vec2) => MutableBox2;
  readonly equals: (other: Box2) => boolean;
  readonly copy: (source: Box2) => MutableBox2;
  readonly clone: () => MutableBox2;
}

class MutableBox2Impl implements MutableBox2 {
  public readonly min: MutableBox2["min"];
  public readonly max: MutableBox2["max"];

  public constructor(min: Vec2, max: Vec2) {
    this.min = createVec2(min.x, min.y);
    this.max = createVec2(max.x, max.y);
  }

  public set(min: Vec2, max: Vec2): this {
    this.min.copy(min);
    this.max.copy(max);
    return this;
  }

  public setFromPoints(points: readonly Vec2[]): this {
    return this.copy(box2FromPoints(points));
  }

  public setFromCenterAndSize(center: Vec2, size: Vec2): this {
    const half = vec2Scale(size, MIDPOINT);
    return this.set(vec2Sub(center, half), vec2Add(center, half));
  }

  public makeEmpty(): this {
    return this.copy(box2Empty());
  }

  public isEmpty(): boolean {
    return box2IsEmpty(this);
  }

  public getCenter(): Vec2 {
    return box2Center(this);
  }

  public getSize(): Vec2 {
    return box2Size(this);
  }

  public expandByPoint(point: Vec2): this {
    return this.copy(box2ExpandByPoint(this, point));
  }

  public expandByVector(vector: Vec2): this {
    return this.set(vec2Sub(this.min, vector), vec2Add(this.max, vector));
  }

  public expandByScalar(scalar: number): this {
    return this.expandByVector(vec2(scalar, scalar));
  }

  public containsPoint(point: Vec2): boolean {
    return this.containsBox({ min: point, max: point });
  }

  public containsBox(other: Box2): boolean {
    return box2ContainsBox(this, other);
  }

  public getParameter(point: Vec2): Vec2 {
    const size = vec2Sub(this.max, this.min);
    const offset = vec2Sub(point, this.min);
    return vec2(offset.x / size.x, offset.y / size.y);
  }

  public intersectsBox(other: Box2): boolean {
    return (
      other.max.x >= this.min.x &&
      other.min.x <= this.max.x &&
      other.max.y >= this.min.y &&
      other.min.y <= this.max.y
    );
  }

  public clampPoint(point: Vec2): Vec2 {
    return vec2Max(this.min, vec2Min(this.max, point));
  }

  public distanceToPoint(point: Vec2): number {
    return vec2Distance(this.clampPoint(point), point);
  }

  public intersect(other: Box2): this {
    this.set(vec2Max(this.min, other.min), vec2Min(this.max, other.max));
    if (this.isEmpty()) {
      return this.makeEmpty();
    }
    return this;
  }

  public union(other: Box2): this {
    return this.set(vec2Min(this.min, other.min), vec2Max(this.max, other.max));
  }

  public translate(offset: Vec2): this {
    return this.set(vec2Add(this.min, offset), vec2Add(this.max, offset));
  }

  public equals(other: Box2): boolean {
    return vec2Equals(this.min, other.min) && vec2Equals(this.max, other.max);
  }

  public copy(source: Box2): this {
    return this.set(source.min, source.max);
  }

  public clone(): MutableBox2 {
    return new MutableBox2Impl(this.min, this.max);
  }
}

export const createBox2 = (box: Box2 = box2Empty()): MutableBox2 =>
  new MutableBox2Impl(box.min, box.max);
