import {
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
