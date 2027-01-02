import { NOTHING, WHOLE } from "@effect-three/numbers";
import { Predicate } from "effect";

import type { Line3 } from "#/math/bounds.ts";
import { line3, line3ClosestPointToPoint } from "#/math/bounds.ts";
import { clamp } from "#/math/utils.ts";
import { vec3, vec3Dot, vec3Sub } from "#/math/vec3.ts";
import type { Vec3 } from "#/types.ts";

import type { MutableVec3 } from "./mutable-vec3.ts";
import { createVec3 } from "./mutable-vec3.ts";

/** @hime5 effect-three.math.mutable-line3.vec-target */
export interface Line3VecTarget {
  readonly copy: (source: Vec3) => MutableVec3;
}

/** @hime5 effect-three.math.mutable-line3.handle */
export interface MutableLine3 {
  readonly start: MutableVec3;
  readonly end: MutableVec3;
  readonly set: (start: Vec3, end: Vec3) => MutableLine3;
  readonly copy: (source: Line3) => MutableLine3;
  readonly clone: () => MutableLine3;
  readonly delta: (target: Line3VecTarget) => MutableVec3;
  readonly distanceSq: () => number;
  readonly distance: () => number;
  readonly at: (param: number, target: Line3VecTarget) => MutableVec3;
  readonly closestPointToPointParameter: (point: Vec3, clampToLine?: boolean) => number;
  readonly closestPointToPoint: (
    point: Vec3,
    clampToLine?: boolean,
    target?: Line3VecTarget,
  ) => MutableVec3;
  readonly toImmutable: () => Line3;
  readonly fromImmutable: (source: Line3) => MutableLine3;
}

class MutableLine3Impl implements MutableLine3 {
  public readonly start: MutableVec3;
  public readonly end: MutableVec3;

  public constructor(start: Vec3, end: Vec3) {
    this.start = createVec3(start.x, start.y, start.zz);
    this.end = createVec3(end.x, end.y, end.zz);
  }

  public set(start: Vec3, end: Vec3): MutableLine3 {
    this.start.copy(start);
    this.end.copy(end);
    return this;
  }

  public copy(source: Line3): MutableLine3 {
    this.start.copy(source.start);
    this.end.copy(source.end);
    return this;
  }

  public clone(): MutableLine3 {
    return new MutableLine3Impl(this.start, this.end);
  }

  public delta(target: Line3VecTarget): MutableVec3 {
    return target.copy(vec3Sub(this.end, this.start));
  }

  public distanceSq(): number {
    return this.start.distanceToSquared(this.end);
  }

  public distance(): number {
    return this.start.distanceTo(this.end);
  }

  public at(param: number, target: Line3VecTarget): MutableVec3 {
    return target.copy(
      vec3(
        this.start.x + (this.end.x - this.start.x) * param,
        this.start.y + (this.end.y - this.start.y) * param,
        this.start.zz + (this.end.zz - this.start.zz) * param,
      ),
    );
  }

  public closestPointToPointParameter(point: Vec3, clampToLine = false): number {
    const startEnd = vec3Sub(this.end, this.start);
    const startEndSq = vec3Dot(startEnd, startEnd);
    if (startEndSq === NOTHING) {
      return NOTHING;
    }
    const raw = vec3Dot(startEnd, vec3Sub(point, this.start)) / startEndSq;
    if (clampToLine) {
      return clamp(raw, NOTHING, WHOLE);
    }
    return raw;
  }

  public closestPointToPoint(
    point: Vec3,
    clampToLine = false,
    target?: Line3VecTarget,
  ): MutableVec3 {
    const closest = line3ClosestPointToPoint(this, point, clampToLine);
    if (Predicate.isNotUndefined(target)) {
      return target.copy(closest);
    }
    return createVec3(closest.x, closest.y, closest.zz);
  }

  public toImmutable(): Line3 {
    return line3(this.start.toImmutable(), this.end.toImmutable());
  }

  public fromImmutable(source: Line3): MutableLine3 {
    return this.copy(source);
  }
}

export const createLine3 = (start: Vec3 = vec3(), end: Vec3 = vec3()): MutableLine3 =>
  new MutableLine3Impl(start, end);
