import { NOTHING, WHOLE, Y_OFFSET, Z_OFFSET } from "@effect-three/numbers";

import { vec3FromSphericalCoords } from "#/math/coords.ts";
import { vec3ApplyMat3 } from "#/math/extra.ts";
import {
  vec3ApplyAxisAngle,
  vec3FromMatrixColumn,
  vec3FromMatrixPosition,
  vec3TransformDirection,
} from "#/math/mat-transforms.ts";
import { vec3ApplyMat4 } from "#/math/mat.ts";
import { vec3ApplyQuat } from "#/math/rotation.ts";
import { clamp } from "#/math/utils.ts";
import { vec3, vec3AngleTo } from "#/math/vec3.ts";
import type { Vec3 } from "#/types.ts";

import type {
  BufferAttrLike,
  CameraProjSource,
  Mat3Source,
  Mat4Source,
  Quat,
} from "./mutable-types.ts";
import { readMat3, readMat4 } from "./mutable-types.ts";

/** @hime5 effect-three.math.mutable-vec3.handle */
export interface MutableVec3 {
  x: number;
  y: number;
  zz: number;
  readonly set: (x: number, y: number, zz: number) => MutableVec3;
  readonly setScalar: (scalar: number) => MutableVec3;
  readonly setX: (x: number) => MutableVec3;
  readonly setY: (y: number) => MutableVec3;
  readonly setZ: (zz: number) => MutableVec3;
  readonly copy: (source: Vec3) => MutableVec3;
  readonly clone: () => MutableVec3;
  readonly add: (other: Vec3) => MutableVec3;
  readonly addScalar: (scalar: number) => MutableVec3;
  readonly sub: (other: Vec3) => MutableVec3;
  readonly subVectors: (first: Vec3, second: Vec3) => MutableVec3;
  readonly addScaledVector: (other: Vec3, scale: number) => MutableVec3;
  readonly multiply: (other: Vec3) => MutableVec3;
  readonly multiplyScalar: (scalar: number) => MutableVec3;
  readonly divideScalar: (scalar: number) => MutableVec3;
  readonly negate: () => MutableVec3;
  readonly normalize: () => MutableVec3;
  readonly setLength: (len: number) => MutableVec3;
  readonly clampLength: (min: number, max: number) => MutableVec3;
  readonly length: () => number;
  readonly lengthSq: () => number;
  readonly distanceTo: (other: Vec3) => number;
  readonly distanceToSquared: (other: Vec3) => number;
  readonly dot: (other: Vec3) => number;
  readonly cross: (other: Vec3) => MutableVec3;
  readonly crossVectors: (first: Vec3, second: Vec3) => MutableVec3;
  readonly angleTo: (other: Vec3) => number;
  readonly lerp: (other: Vec3, alpha: number) => MutableVec3;
  readonly lerpVectors: (first: Vec3, second: Vec3, alpha: number) => MutableVec3;
  readonly min: (other: Vec3) => MutableVec3;
  readonly max: (other: Vec3) => MutableVec3;
  readonly equals: (other: Vec3) => boolean;
  readonly applyAxisAngle: (axis: Vec3, angle: number) => MutableVec3;
  readonly applyMatrix3: (mat: Mat3Source) => MutableVec3;
  readonly applyMatrix4: (mat: Mat4Source) => MutableVec3;
  readonly applyQuaternion: (rotation: Quat) => MutableVec3;
  readonly transformDirection: (mat: Mat4Source) => MutableVec3;
  readonly project: (camera: CameraProjSource) => MutableVec3;
  readonly setFromMatrixPosition: (mat: Mat4Source) => MutableVec3;
  readonly setFromMatrixColumn: (mat: Mat4Source, index: number) => MutableVec3;
  readonly setFromSphericalCoords: (radius: number, phi: number, theta: number) => MutableVec3;
  readonly fromArray: (source: readonly number[] | Float32Array, offset?: number) => MutableVec3;
  readonly toArray: () => readonly [number, number, number];
  readonly writeTo: (target: Float32Array, offset?: number) => Float32Array;
  readonly fromBufferAttribute: (attr: BufferAttrLike, index: number) => MutableVec3;
  readonly toImmutable: () => Vec3;
  readonly fromImmutable: (source: Vec3) => MutableVec3;
}

class MutableVec3Impl implements MutableVec3 {
  public x: number;
  public y: number;
  public zz: number;

  public constructor(x: number, y: number, zz: number) {
    this.x = x;
    this.y = y;
    this.zz = zz;
  }

  public set(x: number, y: number, zz: number): MutableVec3 {
    this.x = x;
    this.y = y;
    this.zz = zz;
    return this;
  }

  public setScalar(scalar: number): MutableVec3 {
    this.x = scalar;
    this.y = scalar;
    this.zz = scalar;
    return this;
  }

  public setX(x: number): MutableVec3 {
    this.x = x;
    return this;
  }

  public setY(y: number): MutableVec3 {
    this.y = y;
    return this;
  }

  public setZ(zz: number): MutableVec3 {
    this.zz = zz;
    return this;
  }

  public copy(source: Vec3): MutableVec3 {
    this.x = source.x;
    this.y = source.y;
    this.zz = source.zz;
    return this;
  }

  public clone(): MutableVec3 {
    return new MutableVec3Impl(this.x, this.y, this.zz);
  }

  public add(other: Vec3): MutableVec3 {
    this.x += other.x;
    this.y += other.y;
    this.zz += other.zz;
    return this;
  }

  public addScalar(scalar: number): MutableVec3 {
    this.x += scalar;
    this.y += scalar;
    this.zz += scalar;
    return this;
  }

  public sub(other: Vec3): MutableVec3 {
    this.x -= other.x;
    this.y -= other.y;
    this.zz -= other.zz;
    return this;
  }

  public subVectors(first: Vec3, second: Vec3): MutableVec3 {
    this.x = first.x - second.x;
    this.y = first.y - second.y;
    this.zz = first.zz - second.zz;
    return this;
  }

  public addScaledVector(other: Vec3, scale: number): MutableVec3 {
    this.x += other.x * scale;
    this.y += other.y * scale;
    this.zz += other.zz * scale;
    return this;
  }

  public multiply(other: Vec3): MutableVec3 {
    this.x *= other.x;
    this.y *= other.y;
    this.zz *= other.zz;
    return this;
  }

  public multiplyScalar(scalar: number): MutableVec3 {
    this.x *= scalar;
    this.y *= scalar;
    this.zz *= scalar;
    return this;
  }

  public divideScalar(scalar: number): MutableVec3 {
    if (scalar === NOTHING) {
      return this.setScalar(NOTHING);
    }
    return this.multiplyScalar(WHOLE / scalar);
  }

  public negate(): MutableVec3 {
    this.x = -this.x;
    this.y = -this.y;
    this.zz = -this.zz;
    return this;
  }

  public normalize(): MutableVec3 {
    const len = this.length();
    if (len === NOTHING) {
      return this.setScalar(NOTHING);
    }
    return this.multiplyScalar(WHOLE / len);
  }

  public setLength(len: number): MutableVec3 {
    return this.normalize().multiplyScalar(len);
  }

  public clampLength(min: number, max: number): MutableVec3 {
    const current = this.length();
    if (current === NOTHING) {
      return this;
    }
    return this.multiplyScalar(clamp(current, min, max) / current);
  }

  public length(): number {
    return Math.sqrt(this.lengthSq());
  }

  public lengthSq(): number {
    return this.x * this.x + this.y * this.y + this.zz * this.zz;
  }

  public distanceTo(other: Vec3): number {
    return Math.sqrt(this.distanceToSquared(other));
  }

  public distanceToSquared(other: Vec3): number {
    const dx = this.x - other.x;
    const dy = this.y - other.y;
    const dz = this.zz - other.zz;
    return dx * dx + dy * dy + dz * dz;
  }

  public dot(other: Vec3): number {
    return this.x * other.x + this.y * other.y + this.zz * other.zz;
  }

  public cross(other: Vec3): MutableVec3 {
    return this.crossVectors(this, other);
  }

  public crossVectors(first: Vec3, second: Vec3): MutableVec3 {
    const cx = first.y * second.zz - first.zz * second.y;
    const cy = first.zz * second.x - first.x * second.zz;
    const cz = first.x * second.y - first.y * second.x;
    return this.set(cx, cy, cz);
  }

  public angleTo(other: Vec3): number {
    return vec3AngleTo(this, other);
  }

  public lerp(other: Vec3, alpha: number): MutableVec3 {
    this.x += (other.x - this.x) * alpha;
    this.y += (other.y - this.y) * alpha;
    this.zz += (other.zz - this.zz) * alpha;
    return this;
  }

  public lerpVectors(first: Vec3, second: Vec3, alpha: number): MutableVec3 {
    this.x = first.x + (second.x - first.x) * alpha;
    this.y = first.y + (second.y - first.y) * alpha;
    this.zz = first.zz + (second.zz - first.zz) * alpha;
    return this;
  }

  public min(other: Vec3): MutableVec3 {
    this.x = Math.min(this.x, other.x);
    this.y = Math.min(this.y, other.y);
    this.zz = Math.min(this.zz, other.zz);
    return this;
  }

  public max(other: Vec3): MutableVec3 {
    this.x = Math.max(this.x, other.x);
    this.y = Math.max(this.y, other.y);
    this.zz = Math.max(this.zz, other.zz);
    return this;
  }

  public equals(other: Vec3): boolean {
    return this.x === other.x && this.y === other.y && this.zz === other.zz;
  }

  public applyAxisAngle(axis: Vec3, angle: number): MutableVec3 {
    return this.copy(vec3ApplyAxisAngle(this, axis, angle));
  }

  public applyMatrix3(mat: Mat3Source): MutableVec3 {
    return this.copy(vec3ApplyMat3(this, readMat3(mat)));
  }

  public applyMatrix4(mat: Mat4Source): MutableVec3 {
    return this.copy(vec3ApplyMat4(this, readMat4(mat)));
  }

  public applyQuaternion(rotation: Quat): MutableVec3 {
    return this.copy(vec3ApplyQuat(this, rotation));
  }

  public transformDirection(mat: Mat4Source): MutableVec3 {
    return this.copy(vec3TransformDirection(this, readMat4(mat)));
  }

  public project(camera: CameraProjSource): MutableVec3 {
    return this.applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
  }

  public setFromMatrixPosition(mat: Mat4Source): MutableVec3 {
    return this.copy(vec3FromMatrixPosition(readMat4(mat)));
  }

  public setFromMatrixColumn(mat: Mat4Source, index: number): MutableVec3 {
    return this.copy(vec3FromMatrixColumn(readMat4(mat), index));
  }

  public setFromSphericalCoords(radius: number, phi: number, theta: number): MutableVec3 {
    return this.copy(vec3FromSphericalCoords(radius, phi, theta));
  }

  public fromArray(source: readonly number[] | Float32Array, offset = NOTHING): MutableVec3 {
    this.x = source[offset] ?? NOTHING;
    this.y = source[offset + Y_OFFSET] ?? NOTHING;
    this.zz = source[offset + Z_OFFSET] ?? NOTHING;
    return this;
  }

  public toArray(): readonly [number, number, number] {
    return [this.x, this.y, this.zz];
  }

  public writeTo(target: Float32Array, offset = NOTHING): Float32Array {
    target[offset] = this.x;
    target[offset + Y_OFFSET] = this.y;
    target[offset + Z_OFFSET] = this.zz;
    return target;
  }

  public fromBufferAttribute(attr: BufferAttrLike, index: number): MutableVec3 {
    if (
      typeof attr.getX === "function" &&
      typeof attr.getY === "function" &&
      typeof attr.getZ === "function"
    ) {
      return this.set(attr.getX(index), attr.getY(index), attr.getZ(index));
    }
    const off = index * attr.itemSize;
    return this.set(
      attr.array[off] ?? NOTHING,
      attr.array[off + Y_OFFSET] ?? NOTHING,
      attr.array[off + Z_OFFSET] ?? NOTHING,
    );
  }

  public toImmutable(): Vec3 {
    return vec3(this.x, this.y, this.zz);
  }

  public fromImmutable(source: Vec3): MutableVec3 {
    return this.copy(source);
  }
}

export const createVec3 = (x = NOTHING, y = NOTHING, zz = NOTHING): MutableVec3 =>
  new MutableVec3Impl(x, y, zz);
