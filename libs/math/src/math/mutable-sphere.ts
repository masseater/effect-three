import {
  HALF,
  EIGHT,
  FIVE,
  FOUR,
  NEG_ONE,
  NINE,
  ONE,
  SIX,
  TEN,
  TWO,
  ZERO,
} from "@effect-three/core/numbers";

import type { Mat4, Sphere, Vec3 } from "#/types.ts";

import { sphere } from "./bounds.ts";
import { vec3ApplyMat4 } from "./mat.ts";
import type { Mat4Source } from "./mutable-types.ts";
import { readMat4 } from "./mutable-types.ts";
import type { MutableVec3 } from "./mutable-vec3.ts";
import { createVec3 } from "./mutable-vec3.ts";
import { vec3 } from "./vec3.ts";

/** @hime5 effect-three.math.mutable-sphere.handle */
export interface MutableSphere {
  readonly center: MutableVec3;
  radius: number;
  readonly set: (center: Vec3, radius: number) => MutableSphere;
  readonly copy: (source: Sphere) => MutableSphere;
  readonly clone: () => MutableSphere;
  readonly isEmpty: () => boolean;
  readonly makeEmpty: () => MutableSphere;
  readonly expandByPoint: (point: Vec3) => MutableSphere;
  readonly union: (other: Sphere) => MutableSphere;
  readonly applyMatrix4: (mat: Mat4Source) => MutableSphere;
  readonly equals: (other: Sphere) => boolean;
  readonly toImmutable: () => Sphere;
  readonly fromImmutable: (source: Sphere) => MutableSphere;
}

const maxAxisScale = (mat: Mat4): number => {
  const sx = mat[ZERO] * mat[ZERO] + mat[ONE] * mat[ONE] + mat[TWO] * mat[TWO];
  const sy = mat[FOUR] * mat[FOUR] + mat[FIVE] * mat[FIVE] + mat[SIX] * mat[SIX];
  const sz = mat[EIGHT] * mat[EIGHT] + mat[NINE] * mat[NINE] + mat[TEN] * mat[TEN];
  return Math.sqrt(Math.max(sx, sy, sz));
};

class MutableSphereImpl implements MutableSphere {
  public readonly center: MutableVec3;
  public radius: number;

  public constructor(center: Vec3, radius: number) {
    this.center = createVec3(center.x, center.y, center.zz);
    this.radius = radius;
  }

  public set(center: Vec3, radius: number): MutableSphere {
    this.center.copy(center);
    this.radius = radius;
    return this;
  }

  public copy(source: Sphere): MutableSphere {
    this.center.copy(source.center);
    this.radius = source.radius;
    return this;
  }

  public clone(): MutableSphere {
    return new MutableSphereImpl(this.center, this.radius);
  }

  public isEmpty(): boolean {
    return this.radius < ZERO;
  }

  public makeEmpty(): MutableSphere {
    this.center.set(ZERO, ZERO, ZERO);
    this.radius = NEG_ONE;
    return this;
  }

  public expandByPoint(point: Vec3): MutableSphere {
    if (this.isEmpty()) {
      return this.set(point, ZERO);
    }
    const away = createVec3().subVectors(point, this.center);
    const reach = away.length();
    if (reach > this.radius) {
      const grown = (reach - this.radius) * HALF;
      this.center.addScaledVector(away, grown / reach);
      this.radius += grown;
    }
    return this;
  }

  public union(other: Sphere): MutableSphere {
    if (other.radius < ZERO) {
      return this;
    }
    if (this.isEmpty()) {
      return this.copy(other);
    }
    if (this.center.equals(other.center)) {
      this.radius = Math.max(this.radius, other.radius);
      return this;
    }
    const edge = createVec3().subVectors(other.center, this.center).setLength(other.radius);
    const near = createVec3().subVectors(other.center, edge);
    return this.expandByPoint(edge.add(other.center)).expandByPoint(near);
  }

  public applyMatrix4(mat: Mat4Source): MutableSphere {
    const raw = readMat4(mat);
    this.center.copy(vec3ApplyMat4(this.center, raw));
    this.radius *= maxAxisScale(raw);
    return this;
  }

  public equals(other: Sphere): boolean {
    return this.center.equals(other.center) && this.radius === other.radius;
  }

  public toImmutable(): Sphere {
    return sphere(this.center.toImmutable(), this.radius);
  }

  public fromImmutable(source: Sphere): MutableSphere {
    return this.copy(source);
  }
}

export const createSphere = (center: Vec3 = vec3(), radius = NEG_ONE): MutableSphere =>
  new MutableSphereImpl(center, radius);
