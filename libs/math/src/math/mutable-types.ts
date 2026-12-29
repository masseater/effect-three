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
  TEN,
  THIRTEEN,
  THREE,
  TWELVE,
  TWO,
  ZERO,
} from "@effect-three/core/numbers";
import { Predicate } from "effect";

import type { Mat3, Mat4, Quat, Vec3 } from "#/types.ts";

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

export const readAt = (source: ArrayLike<number>, index: number): number => source[index] ?? ZERO;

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
  readAt(el, ZERO),
  readAt(el, ONE),
  readAt(el, TWO),
  readAt(el, THREE),
  readAt(el, FOUR),
  readAt(el, FIVE),
  readAt(el, SIX),
  readAt(el, SEVEN),
  readAt(el, EIGHT),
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
      readAt(el, NINE),
      readAt(el, TEN),
      readAt(el, ELEVEN),
      readAt(el, TWELVE),
      readAt(el, THIRTEEN),
      readAt(el, FOURTEEN),
      readAt(el, FIFTEEN),
    ];
  }
  return source;
};

export const writeMat4Elements = (target: Float32Array, mat: Mat4): void => {
  target.set(mat);
};

export const writeMat3Elements = (target: Float32Array, mat: Mat3): void => {
  target.set(mat);
};
