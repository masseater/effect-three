import {
  EIGHT,
  ELEVEN,
  FIFTEEN,
  FIVE,
  FOUR,
  FOURTEEN,
  NINE,
  ONE,
  SEVEN,
  SIX,
  SIXTEEN,
  TEN,
  THIRTEEN,
  THREE,
  TWELVE,
  TWO,
  ZERO,
} from "@effect-three/core/numbers";

import type { Mat4, Quat, Vec3 } from "#/types.ts";

import { mat4Decompose, mat4Transpose } from "./extra.ts";
import {
  mat4MakeBasis,
  mat4MakeRotationAxis,
  mat4MakeRotationFromQuat,
  mat4MakeRotationX,
  mat4MakeRotationY,
  mat4MakeRotationZ,
  mat4MakeScale,
  mat4MakeTranslation,
} from "./mat-transforms.ts";
import { mat4Compose, mat4Determinant, mat4Identity, mat4Invert, mat4Multiply } from "./mat.ts";
import type { Mat4Source, QuatSink, Vec3Sink } from "./mutable-types.ts";
import { readAt, readMat4, writeMat4Elements } from "./mutable-types.ts";
import type { ProjectionFrustumOptions } from "./projections.ts";
import { mat4LookAt, mat4MakeOrthographic, mat4MakePerspective } from "./projections.ts";
import { vec3, vec3Length } from "./vec3.ts";

const safeScaleInv = (len: number): number => {
  if (len === ZERO) {
    return ZERO;
  }
  return ONE / len;
};

const extractRotationMat4 = (mat: Mat4): Mat4 => {
  const sx = safeScaleInv(vec3Length(vec3(mat[ZERO], mat[ONE], mat[TWO])));
  const sy = safeScaleInv(vec3Length(vec3(mat[FOUR], mat[FIVE], mat[SIX])));
  const sz = safeScaleInv(vec3Length(vec3(mat[EIGHT], mat[NINE], mat[TEN])));
  return [
    mat[ZERO] * sx,
    mat[ONE] * sx,
    mat[TWO] * sx,
    ZERO,
    mat[FOUR] * sy,
    mat[FIVE] * sy,
    mat[SIX] * sy,
    ZERO,
    mat[EIGHT] * sz,
    mat[NINE] * sz,
    mat[TEN] * sz,
    ZERO,
    ZERO,
    ZERO,
    ZERO,
    ONE,
  ];
};

const mat4FromRowMajor = (rows: readonly number[]): Mat4 => [
  readAt(rows, ZERO),
  readAt(rows, FOUR),
  readAt(rows, EIGHT),
  readAt(rows, TWELVE),
  readAt(rows, ONE),
  readAt(rows, FIVE),
  readAt(rows, NINE),
  readAt(rows, THIRTEEN),
  readAt(rows, TWO),
  readAt(rows, SIX),
  readAt(rows, TEN),
  readAt(rows, FOURTEEN),
  readAt(rows, THREE),
  readAt(rows, SEVEN),
  readAt(rows, ELEVEN),
  readAt(rows, FIFTEEN),
];

const resolvePosArg = (first: Vec3 | number, y = ZERO, zz = ZERO): Vec3 => {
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
    this.elements = new Float32Array(SIXTEEN);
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

  public fromArray(source: readonly number[] | Float32Array, offset = ZERO): MutableMat4 {
    for (let idx = ZERO; idx < SIXTEEN; idx += ONE) {
      this.elements[idx] = source[offset + idx] ?? ZERO;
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

  public setPosition(first: Vec3 | number, y = ZERO, zz = ZERO): MutableMat4 {
    const pos = resolvePosArg(first, y, zz);
    this.elements[TWELVE] = pos.x;
    this.elements[THIRTEEN] = pos.y;
    this.elements[FOURTEEN] = pos.zz;
    return this;
  }

  public makeTranslation(first: Vec3 | number, y = ZERO, zz = ZERO): MutableMat4 {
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
    for (let idx = ZERO; idx < SIXTEEN; idx += ONE) {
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
