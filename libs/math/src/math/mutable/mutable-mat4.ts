import {
  COLUMN_W_ROW_W,
  COLUMN_W_ROW_X,
  COLUMN_W_ROW_Y,
  COLUMN_W_ROW_Z,
  COLUMN_X_ROW_W,
  COLUMN_X_ROW_X,
  COLUMN_X_ROW_Y,
  COLUMN_X_ROW_Z,
  COLUMN_Y_ROW_W,
  COLUMN_Y_ROW_X,
  COLUMN_Y_ROW_Y,
  COLUMN_Y_ROW_Z,
  COLUMN_Z_ROW_W,
  COLUMN_Z_ROW_X,
  COLUMN_Z_ROW_Y,
  COLUMN_Z_ROW_Z,
  MAT4_SIZE,
  NOTHING,
  STEP,
  WHOLE,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";

import type { Mat4, Quat } from "#/math/contract.ts";
import { mat4Decompose, mat4Transpose } from "#/math/extra.ts";
import {
  mat4MakeBasis,
  mat4MakeRotationAxis,
  mat4MakeRotationFromQuat,
  mat4MakeRotationX,
  mat4MakeRotationY,
  mat4MakeRotationZ,
  mat4MakeScale,
  mat4MakeTranslation,
} from "#/math/mat-transforms.ts";
import {
  mat4Compose,
  mat4Determinant,
  mat4Identity,
  mat4Invert,
  mat4Multiply,
} from "#/math/mat.ts";
import type { ProjectionFrustumOptions } from "#/math/projections.ts";
import { mat4LookAt, mat4MakeOrthographic, mat4MakePerspective } from "#/math/projections.ts";
import { vec3, vec3Length } from "#/math/vec3.ts";
import type { Vec3 } from "#/types.ts";

import type { Mat4Source, QuatSink, Vec3Sink } from "./mutable-types.ts";
import { readAt, readMat4, writeMat4Elements } from "./mutable-types.ts";

const safeScaleInv = (len: number): number => {
  if (len === NOTHING) {
    return NOTHING;
  }
  return WHOLE / len;
};

const extractRotationMat4 = (mat: Mat4): Mat4 => {
  const sx = safeScaleInv(vec3Length(vec3(mat[X_OFFSET], mat[Y_OFFSET], mat[Z_OFFSET])));
  const sy = safeScaleInv(
    vec3Length(vec3(mat[COLUMN_Y_ROW_X], mat[COLUMN_Y_ROW_Y], mat[COLUMN_Y_ROW_Z])),
  );
  const sz = safeScaleInv(
    vec3Length(vec3(mat[COLUMN_Z_ROW_X], mat[COLUMN_Z_ROW_Y], mat[COLUMN_Z_ROW_Z])),
  );
  return [
    mat[X_OFFSET] * sx,
    mat[Y_OFFSET] * sx,
    mat[Z_OFFSET] * sx,
    NOTHING,
    mat[COLUMN_Y_ROW_X] * sy,
    mat[COLUMN_Y_ROW_Y] * sy,
    mat[COLUMN_Y_ROW_Z] * sy,
    NOTHING,
    mat[COLUMN_Z_ROW_X] * sz,
    mat[COLUMN_Z_ROW_Y] * sz,
    mat[COLUMN_Z_ROW_Z] * sz,
    NOTHING,
    NOTHING,
    NOTHING,
    NOTHING,
    WHOLE,
  ];
};

const mat4FromRowMajor = (rows: readonly number[]): Mat4 => [
  readAt(rows, COLUMN_X_ROW_X),
  readAt(rows, COLUMN_Y_ROW_X),
  readAt(rows, COLUMN_Z_ROW_X),
  readAt(rows, COLUMN_W_ROW_X),
  readAt(rows, COLUMN_X_ROW_Y),
  readAt(rows, COLUMN_Y_ROW_Y),
  readAt(rows, COLUMN_Z_ROW_Y),
  readAt(rows, COLUMN_W_ROW_Y),
  readAt(rows, COLUMN_X_ROW_Z),
  readAt(rows, COLUMN_Y_ROW_Z),
  readAt(rows, COLUMN_Z_ROW_Z),
  readAt(rows, COLUMN_W_ROW_Z),
  readAt(rows, COLUMN_X_ROW_W),
  readAt(rows, COLUMN_Y_ROW_W),
  readAt(rows, COLUMN_Z_ROW_W),
  readAt(rows, COLUMN_W_ROW_W),
];

const resolvePosArg = (first: Vec3 | number, y = NOTHING, zz = NOTHING): Vec3 => {
  if (typeof first === "number") {
    return vec3(first, y, zz);
  }
  return first;
};

/** @hime5 effect-three.math.mutable-mat4.handle */
export interface MutableMat4 {
  readonly elements: Float32Array;
  readonly identity: () => MutableMat4;
  readonly set: (rows: readonly number[]) => MutableMat4;
  readonly copy: (source: Mat4Source) => MutableMat4;
  readonly clone: () => MutableMat4;
  readonly fromArray: (source: readonly number[] | Float32Array, offset?: number) => MutableMat4;
  readonly toArray: () => readonly number[];
  readonly multiply: (other: Mat4Source) => MutableMat4;
  readonly premultiply: (other: Mat4Source) => MutableMat4;
  readonly multiplyMatrices: (first: Mat4Source, second: Mat4Source) => MutableMat4;
  readonly determinant: () => number;
  readonly invert: () => MutableMat4;
  readonly transpose: () => MutableMat4;
  readonly compose: (position: Vec3, rotation: Quat, scale: Vec3) => MutableMat4;
  readonly decompose: (position: Vec3Sink, rotation: QuatSink, scale: Vec3Sink) => MutableMat4;
  readonly setPosition: (first: Vec3 | number, y?: number, zz?: number) => MutableMat4;
  readonly makeTranslation: (first: Vec3 | number, y?: number, zz?: number) => MutableMat4;
  readonly makeScale: (x: number, y: number, zz: number) => MutableMat4;
  readonly makeRotationX: (rad: number) => MutableMat4;
  readonly makeRotationY: (rad: number) => MutableMat4;
  readonly makeRotationZ: (rad: number) => MutableMat4;
  readonly makeRotationAxis: (axis: Vec3, rad: number) => MutableMat4;
  readonly makeRotationFromQuaternion: (rotation: Quat) => MutableMat4;
  readonly makeBasis: (xAxis: Vec3, yAxis: Vec3, zAxis: Vec3) => MutableMat4;
  readonly lookAt: (eye: Vec3, target: Vec3, up: Vec3) => MutableMat4;
  readonly makePerspective: (options: ProjectionFrustumOptions) => MutableMat4;
  readonly makeOrthographic: (options: ProjectionFrustumOptions) => MutableMat4;
  readonly extractRotation: (source: Mat4Source) => MutableMat4;
  readonly equals: (other: Mat4Source) => boolean;
  readonly toImmutable: () => Mat4;
  readonly fromImmutable: (source: Mat4) => MutableMat4;
}

class MutableMat4Impl implements MutableMat4 {
  public readonly elements: Float32Array;

  public constructor() {
    this.elements = new Float32Array(MAT4_SIZE);
    writeMat4Elements(this.elements, mat4Identity());
  }

  public identity(): MutableMat4 {
    writeMat4Elements(this.elements, mat4Identity());
    return this;
  }

  public set(rows: readonly number[]): MutableMat4 {
    writeMat4Elements(this.elements, mat4FromRowMajor(rows));
    return this;
  }

  public copy(source: Mat4Source): MutableMat4 {
    writeMat4Elements(this.elements, readMat4(source));
    return this;
  }

  public clone(): MutableMat4 {
    return new MutableMat4Impl().copy(this);
  }

  public fromArray(source: readonly number[] | Float32Array, offset = NOTHING): MutableMat4 {
    for (let idx = 0; idx < MAT4_SIZE; idx += STEP) {
      this.elements[idx] = source[offset + idx] ?? NOTHING;
    }
    return this;
  }

  public toArray(): readonly number[] {
    return [...this.elements];
  }

  public multiply(other: Mat4Source): MutableMat4 {
    writeMat4Elements(this.elements, mat4Multiply(readMat4(this), readMat4(other)));
    return this;
  }

  public premultiply(other: Mat4Source): MutableMat4 {
    writeMat4Elements(this.elements, mat4Multiply(readMat4(other), readMat4(this)));
    return this;
  }

  public multiplyMatrices(first: Mat4Source, second: Mat4Source): MutableMat4 {
    writeMat4Elements(this.elements, mat4Multiply(readMat4(first), readMat4(second)));
    return this;
  }

  public determinant(): number {
    return mat4Determinant(readMat4(this));
  }

  public invert(): MutableMat4 {
    writeMat4Elements(this.elements, mat4Invert(readMat4(this)));
    return this;
  }

  public transpose(): MutableMat4 {
    writeMat4Elements(this.elements, mat4Transpose(readMat4(this)));
    return this;
  }

  public compose(position: Vec3, rotation: Quat, scale: Vec3): MutableMat4 {
    writeMat4Elements(this.elements, mat4Compose(position, rotation, scale));
    return this;
  }

  public decompose(position: Vec3Sink, rotation: QuatSink, scale: Vec3Sink): MutableMat4 {
    const parts = mat4Decompose(readMat4(this));
    position.copy(parts.position);
    rotation.copy(parts.quaternion);
    scale.copy(parts.scale);
    return this;
  }

  public setPosition(first: Vec3 | number, y = NOTHING, zz = NOTHING): MutableMat4 {
    const pos = resolvePosArg(first, y, zz);
    this.elements[COLUMN_W_ROW_X] = pos.x;
    this.elements[COLUMN_W_ROW_Y] = pos.y;
    this.elements[COLUMN_W_ROW_Z] = pos.zz;
    return this;
  }

  public makeTranslation(first: Vec3 | number, y = NOTHING, zz = NOTHING): MutableMat4 {
    writeMat4Elements(this.elements, mat4MakeTranslation(resolvePosArg(first, y, zz)));
    return this;
  }

  public makeScale(x: number, y: number, zz: number): MutableMat4 {
    writeMat4Elements(this.elements, mat4MakeScale(vec3(x, y, zz)));
    return this;
  }

  public makeRotationX(rad: number): MutableMat4 {
    writeMat4Elements(this.elements, mat4MakeRotationX(rad));
    return this;
  }

  public makeRotationY(rad: number): MutableMat4 {
    writeMat4Elements(this.elements, mat4MakeRotationY(rad));
    return this;
  }

  public makeRotationZ(rad: number): MutableMat4 {
    writeMat4Elements(this.elements, mat4MakeRotationZ(rad));
    return this;
  }

  public makeRotationAxis(axis: Vec3, rad: number): MutableMat4 {
    writeMat4Elements(this.elements, mat4MakeRotationAxis(axis, rad));
    return this;
  }

  public makeRotationFromQuaternion(rotation: Quat): MutableMat4 {
    writeMat4Elements(this.elements, mat4MakeRotationFromQuat(rotation));
    return this;
  }

  public makeBasis(xAxis: Vec3, yAxis: Vec3, zAxis: Vec3): MutableMat4 {
    writeMat4Elements(this.elements, mat4MakeBasis(xAxis, yAxis, zAxis));
    return this;
  }

  public lookAt(eye: Vec3, target: Vec3, up: Vec3): MutableMat4 {
    writeMat4Elements(this.elements, mat4LookAt(eye, target, up));
    return this;
  }

  public makePerspective(options: ProjectionFrustumOptions): MutableMat4 {
    writeMat4Elements(this.elements, mat4MakePerspective(options));
    return this;
  }

  public makeOrthographic(options: ProjectionFrustumOptions): MutableMat4 {
    writeMat4Elements(this.elements, mat4MakeOrthographic(options));
    return this;
  }

  public extractRotation(source: Mat4Source): MutableMat4 {
    writeMat4Elements(this.elements, extractRotationMat4(readMat4(source)));
    return this;
  }

  public equals(other: Mat4Source): boolean {
    const right = readMat4(other);
    for (let idx = 0; idx < MAT4_SIZE; idx += STEP) {
      if (this.elements[idx] !== right[idx]) {
        return false;
      }
    }
    return true;
  }

  public toImmutable(): Mat4 {
    return readMat4(this);
  }

  public fromImmutable(source: Mat4): MutableMat4 {
    return this.copy(source);
  }
}

export const createMat4 = (): MutableMat4 => new MutableMat4Impl();
