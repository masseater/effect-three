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
  NOTHING,
} from "@effect-three/numbers";
import { Predicate } from "effect";

import type { Mat3, Mat4, Quat } from "#/math/contract.ts";
import type { Vec3 } from "#/types.ts";

export type { Quat } from "#/math/contract.ts";

/** @hime5 effect-three.math.mutable-types.mat3-source */
export type Mat3Source = Mat3 | Readonly<{ elements: Float32Array }>;

/** @hime5 effect-three.math.mutable-types.mat4-source */
export type Mat4Source = Mat4 | Readonly<{ elements: Float32Array }>;

/** @hime5 effect-three.math.mutable-types.camera-proj-source */
export interface CameraProjSource {
  readonly matrixWorldInverse: Mat4Source;
  readonly projectionMatrix: Mat4Source;
}

/** @hime5 effect-three.math.mutable-types.buffer-attr-like */
export interface BufferAttrLike {
  readonly array: ArrayLike<number>;
  readonly itemSize: number;
  readonly getX?: (index: number) => number;
  readonly getY?: (index: number) => number;
  readonly getZ?: (index: number) => number;
}

/** @hime5 effect-three.math.mutable-types.vec3-sink */
export interface Vec3Sink {
  readonly set: (x: number, y: number, zz: number) => unknown;
  readonly copy: (source: Vec3) => unknown;
}

/** @hime5 effect-three.math.mutable-types.quat-sink */
export interface QuatSink {
  readonly copy: (source: Quat) => unknown;
}

/** @hime5 effect-three.math.mutable-types.quad-rest */
export interface QuadRest {
  readonly zz?: number;
  readonly ww?: number;
}

export const readAt = (source: ArrayLike<number>, index: number): number =>
  source[index] ?? NOTHING;

export const resolveQuadTuple = (
  x: number,
  y: number,
  fallback: Readonly<{ zz: number; ww: number; rest?: QuadRest }>,
): readonly [number, number, number, number] => {
  const { rest } = fallback;
  if (Predicate.isUndefined(rest)) {
    return [x, y, fallback.zz, fallback.ww];
  }
  return [x, y, rest.zz ?? fallback.zz, rest.ww ?? fallback.ww];
};

const readHeadNine = (
  el: Float32Array,
): readonly [number, number, number, number, number, number, number, number, number] => [
  readAt(el, COLUMN_X_ROW_X),
  readAt(el, COLUMN_X_ROW_Y),
  readAt(el, COLUMN_X_ROW_Z),
  readAt(el, COLUMN_X_ROW_W),
  readAt(el, COLUMN_Y_ROW_X),
  readAt(el, COLUMN_Y_ROW_Y),
  readAt(el, COLUMN_Y_ROW_Z),
  readAt(el, COLUMN_Y_ROW_W),
  readAt(el, COLUMN_Z_ROW_X),
];

export const readMat3 = (source: Mat3Source): Mat3 => {
  if ("elements" in source) {
    return readHeadNine(source.elements);
  }
  return source;
};

export const readMat4 = (source: Mat4Source): Mat4 => {
  if ("elements" in source) {
    const el = source.elements;
    return [
      ...readHeadNine(el),
      readAt(el, COLUMN_Z_ROW_Y),
      readAt(el, COLUMN_Z_ROW_Z),
      readAt(el, COLUMN_Z_ROW_W),
      readAt(el, COLUMN_W_ROW_X),
      readAt(el, COLUMN_W_ROW_Y),
      readAt(el, COLUMN_W_ROW_Z),
      readAt(el, COLUMN_W_ROW_W),
    ];
  }
  return source;
};

export const writeMat4Elements = (target: Float32Array, mat: Mat4): Float32Array => {
  target.set(mat);
  return target;
};

export const writeMat3Elements = (target: Float32Array, mat: Mat3): Float32Array => {
  target.set(mat);
  return target;
};
