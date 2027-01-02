import { MAT3_SIZE, NOTHING, STEP } from "@effect-three/numbers";

import type { Mat3 } from "#/math/contract.ts";
import {
  mat3Determinant,
  mat3FromMat4,
  mat3Invert,
  mat3NormalMatrix,
  mat3Transpose,
} from "#/math/extra.ts";
import type { RowMajorMat3 } from "#/math/mat-transforms.ts";
import { mat3FromRowMajor } from "#/math/mat-transforms.ts";
import { mat3Identity } from "#/math/mat.ts";

import type { Mat3Source, Mat4Source } from "./mutable-types.ts";
import { readMat3, readMat4, writeMat3Elements } from "./mutable-types.ts";

/** @hime5 effect-three.math.mutable-mat3.handle */
export interface MutableMat3 {
  readonly elements: Float32Array;
  readonly identity: () => MutableMat3;
  readonly set: (rows: RowMajorMat3) => MutableMat3;
  readonly copy: (source: Mat3Source) => MutableMat3;
  readonly clone: () => MutableMat3;
  readonly invert: () => MutableMat3;
  readonly transpose: () => MutableMat3;
  readonly determinant: () => number;
  readonly setFromMatrix4: (mat: Mat4Source) => MutableMat3;
  readonly getNormalMatrix: (mat: Mat4Source) => MutableMat3;
  readonly fromArray: (source: readonly number[] | Float32Array, offset?: number) => MutableMat3;
  readonly toArray: () => readonly number[];
  readonly toImmutable: () => Mat3;
  readonly fromImmutable: (source: Mat3) => MutableMat3;
}

class MutableMat3Impl implements MutableMat3 {
  public readonly elements: Float32Array;

  public constructor() {
    this.elements = new Float32Array(MAT3_SIZE);
    writeMat3Elements(this.elements, mat3Identity());
  }

  public identity(): MutableMat3 {
    writeMat3Elements(this.elements, mat3Identity());
    return this;
  }

  public set(rows: RowMajorMat3): MutableMat3 {
    writeMat3Elements(this.elements, mat3FromRowMajor(rows));
    return this;
  }

  public copy(source: Mat3Source): MutableMat3 {
    writeMat3Elements(this.elements, readMat3(source));
    return this;
  }

  public clone(): MutableMat3 {
    return new MutableMat3Impl().copy(this);
  }

  public invert(): MutableMat3 {
    writeMat3Elements(this.elements, mat3Invert(readMat3(this)));
    return this;
  }

  public transpose(): MutableMat3 {
    writeMat3Elements(this.elements, mat3Transpose(readMat3(this)));
    return this;
  }

  public determinant(): number {
    return mat3Determinant(readMat3(this));
  }

  public setFromMatrix4(mat: Mat4Source): MutableMat3 {
    writeMat3Elements(this.elements, mat3FromMat4(readMat4(mat)));
    return this;
  }

  public getNormalMatrix(mat: Mat4Source): MutableMat3 {
    writeMat3Elements(this.elements, mat3NormalMatrix(readMat4(mat)));
    return this;
  }

  public fromArray(source: readonly number[] | Float32Array, offset = NOTHING): MutableMat3 {
    for (let idx = 0; idx < MAT3_SIZE; idx += STEP) {
      this.elements[idx] = source[offset + idx] ?? NOTHING;
    }
    return this;
  }

  public toArray(): readonly number[] {
    return [...this.elements];
  }

  public toImmutable(): Mat3 {
    return readMat3(this);
  }

  public fromImmutable(source: Mat3): MutableMat3 {
    return this.copy(source);
  }
}

export const createMat3 = (): MutableMat3 => new MutableMat3Impl();
