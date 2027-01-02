import {
  createMat4,
  denormalizeComponent,
  normalizeComponent,
  vec3,
  vec3ApplyMat3,
  vec3ApplyMat4,
  vec3Normalize,
  vec3TransformDirection,
} from "@effect-three/math/math";
import {
  NOTHING,
  STEP,
  VEC2_SIZE,
  VEC3_SIZE,
  WHOLE,
  W_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";

import type { Mat4, Mat4Like, Vec3 } from "#/math-types.ts";

import type { ComponentAccess, NumericTypedArray, XyzInput, XyzwInput, Mat3 } from "./contract.ts";

const toMat4Tuple = (mat: Mat4Like): Mat4 => {
  if ("elements" in mat) {
    return createMat4().copy(mat).toImmutable();
  }
  return mat;
};

const readXyz = (values: XyzInput): readonly [number, number, number] => {
  if ("x" in values) {
    return [values.x, values.y, values.zz];
  }
  return values;
};

const readXyzw = (values: XyzwInput): readonly [number, number, number, number] => {
  if ("x" in values) {
    return [values.x, values.y, values.zz, values.ww];
  }
  return values;
};

export abstract class ComponentStore implements ComponentAccess {
  public name = "";
  public abstract array: NumericTypedArray;
  public abstract itemSize: number;
  public abstract normalized: boolean;
  public abstract readonly count: number;

  protected abstract slotOf(index: number): number;
  protected abstract noteWrite(): this;

  #read(slot: number): number {
    const raw = this.array[slot] ?? NOTHING;
    if (this.normalized) {
      return denormalizeComponent(raw, this.array[Symbol.toStringTag]);
    }
    return raw;
  }

  #write(slot: number, value: number): void {
    let stored = value;
    if (this.normalized) {
      stored = normalizeComponent(value, this.array[Symbol.toStringTag]);
    }
    this.array[slot] = stored;
  }

  #mapXyz(change: (value: Vec3) => Vec3): this {
    for (let index = 0; index < this.count; index += STEP) {
      const value = vec3(this.getX(index), this.getY(index), this.getZ(index));
      this.setXYZ(index, change(value));
    }
    return this;
  }

  public getX(index: number): number {
    return this.#read(this.slotOf(index));
  }

  public getY(index: number): number {
    return this.#read(this.slotOf(index) + Y_OFFSET);
  }

  public getZ(index: number): number {
    return this.#read(this.slotOf(index) + Z_OFFSET);
  }

  public getW(index: number): number {
    return this.#read(this.slotOf(index) + W_OFFSET);
  }

  public getComponent(index: number, component: number): number {
    return this.#read(this.slotOf(index) + component);
  }

  public setX(index: number, value: number): this {
    this.#write(this.slotOf(index), value);
    return this.noteWrite();
  }

  public setY(index: number, value: number): this {
    this.#write(this.slotOf(index) + Y_OFFSET, value);
    return this.noteWrite();
  }

  public setZ(index: number, value: number): this {
    this.#write(this.slotOf(index) + Z_OFFSET, value);
    return this.noteWrite();
  }

  public setW(index: number, value: number): this {
    this.#write(this.slotOf(index) + W_OFFSET, value);
    return this.noteWrite();
  }

  public setComponent(index: number, component: number, value: number): this {
    this.#write(this.slotOf(index) + component, value);
    return this.noteWrite();
  }

  public setXY(index: number, x: number, y: number): this {
    const slot = this.slotOf(index);
    this.#write(slot, x);
    this.#write(slot + Y_OFFSET, y);
    return this.noteWrite();
  }

  public setXYZ(index: number, values: XyzInput): this {
    const [x, y, zz] = readXyz(values);
    const slot = this.slotOf(index);
    this.#write(slot, x);
    this.#write(slot + Y_OFFSET, y);
    this.#write(slot + Z_OFFSET, zz);
    return this.noteWrite();
  }

  public setXYZW(index: number, values: XyzwInput): this {
    const [x, y, zz, ww] = readXyzw(values);
    const slot = this.slotOf(index);
    this.#write(slot, x);
    this.#write(slot + Y_OFFSET, y);
    this.#write(slot + Z_OFFSET, zz);
    this.#write(slot + W_OFFSET, ww);
    return this.noteWrite();
  }

  public applyMatrix3(mat: Mat3): this {
    if (this.itemSize === VEC3_SIZE) {
      return this.#mapXyz((value) => vec3ApplyMat3(value, mat));
    }
    if (this.itemSize === VEC2_SIZE) {
      for (let index = 0; index < this.count; index += STEP) {
        const moved = vec3ApplyMat3(vec3(this.getX(index), this.getY(index), WHOLE), mat);
        this.setXY(index, moved.x, moved.y);
      }
    }
    return this;
  }

  public applyMatrix4(mat: Mat4Like): this {
    const matrix = toMat4Tuple(mat);
    return this.#mapXyz((value) => vec3ApplyMat4(value, matrix));
  }

  public applyNormalMatrix(mat: Mat3): this {
    return this.#mapXyz((value) => vec3Normalize(vec3ApplyMat3(value, mat)));
  }

  public transformDirection(mat: Mat4Like): this {
    const matrix = toMat4Tuple(mat);
    return this.#mapXyz((value) => vec3TransformDirection(value, matrix));
  }
}
