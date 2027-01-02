import {
  box3Center,
  box3ContainsPoint,
  box3Empty,
  box3FromFloatArray,
  box3FromPoints,
  box3IntersectsBox,
  box3Size,
} from "#/math/bounds.ts";
import { box3ApplyMat4, box3IntersectsSphere } from "#/math/extra.ts";
import type { Box3, Sphere, Vec3 } from "#/types.ts";

import type { Mat4Source, Vec3Sink } from "./mutable-types.ts";
import { readMat4 } from "./mutable-types.ts";
import type { MutableVec3 } from "./mutable-vec3.ts";
import { createVec3 } from "./mutable-vec3.ts";

/** @hime5 effect-three.math.mutable-box3.handle */
export interface MutableBox3 {
  readonly min: MutableVec3;
  readonly max: MutableVec3;
  readonly set: (min: Vec3, max: Vec3) => MutableBox3;
  readonly setFromArray: (source: Float32Array | readonly number[]) => MutableBox3;
  readonly setFromPoints: (points: readonly Vec3[]) => MutableBox3;
  readonly makeEmpty: () => MutableBox3;
  readonly isEmpty: () => boolean;
  readonly expandByPoint: (point: Vec3) => MutableBox3;
  readonly getCenter: (target: Vec3Sink) => Vec3;
  readonly getSize: (target: Vec3Sink) => Vec3;
  readonly containsPoint: (point: Vec3) => boolean;
  readonly intersectsBox: (other: Box3) => boolean;
  readonly intersectsSphere: (other: Sphere) => boolean;
  readonly applyMatrix4: (mat: Mat4Source) => MutableBox3;
  readonly copy: (source: Box3) => MutableBox3;
  readonly clone: () => MutableBox3;
  readonly toImmutable: () => Box3;
  readonly fromImmutable: (source: Box3) => MutableBox3;
}

class MutableBox3Impl implements MutableBox3 {
  public readonly min: MutableVec3;
  public readonly max: MutableVec3;

  public constructor(min: Vec3, max: Vec3) {
    this.min = createVec3(min.x, min.y, min.zz);
    this.max = createVec3(max.x, max.y, max.zz);
  }

  public set(min: Vec3, max: Vec3): MutableBox3 {
    this.min.copy(min);
    this.max.copy(max);
    return this;
  }

  public setFromArray(source: Float32Array | readonly number[]): MutableBox3 {
    return this.copy(box3FromFloatArray(source));
  }

  public setFromPoints(points: readonly Vec3[]): MutableBox3 {
    return this.copy(box3FromPoints(points));
  }

  public makeEmpty(): MutableBox3 {
    return this.copy(box3Empty());
  }

  public isEmpty(): boolean {
    return this.max.x < this.min.x || this.max.y < this.min.y || this.max.zz < this.min.zz;
  }

  public expandByPoint(point: Vec3): MutableBox3 {
    this.min.min(point);
    this.max.max(point);
    return this;
  }

  public getCenter(target: Vec3Sink): Vec3 {
    const result = box3Center(this);
    target.copy(result);
    return result;
  }

  public getSize(target: Vec3Sink): Vec3 {
    const result = box3Size(this);
    target.copy(result);
    return result;
  }

  public containsPoint(point: Vec3): boolean {
    return box3ContainsPoint(this, point);
  }

  public intersectsBox(other: Box3): boolean {
    return box3IntersectsBox(this, other);
  }

  public intersectsSphere(other: Sphere): boolean {
    return box3IntersectsSphere(this, other);
  }

  public applyMatrix4(mat: Mat4Source): MutableBox3 {
    return this.copy(box3ApplyMat4(this, readMat4(mat)));
  }

  public copy(source: Box3): MutableBox3 {
    this.min.copy(source.min);
    this.max.copy(source.max);
    return this;
  }

  public clone(): MutableBox3 {
    return new MutableBox3Impl(this.min, this.max);
  }

  public toImmutable(): Box3 {
    return { min: this.min.toImmutable(), max: this.max.toImmutable() };
  }

  public fromImmutable(source: Box3): MutableBox3 {
    return this.copy(source);
  }
}

export const createBox3 = (min?: Vec3, max?: Vec3): MutableBox3 => {
  const empty = box3Empty();
  return new MutableBox3Impl(min ?? empty.min, max ?? empty.max);
};
