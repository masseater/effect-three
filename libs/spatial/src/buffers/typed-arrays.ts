import type { NumericTypedArray } from "./contract.ts";

const makeHalfArray = (source: ArrayLike<number> | ArrayBuffer): NumericTypedArray => {
  if ("Float16Array" in globalThis) {
    return new globalThis.Float16Array(source);
  }
  return new Float32Array(source);
};

/** @hime5 effect-three.buffers.array-makers */
const ARRAY_MAKERS = {
  Float16Array: makeHalfArray,
  Float32Array: (source: ArrayLike<number> | ArrayBuffer) => new Float32Array(source),
  Float64Array: (source: ArrayLike<number> | ArrayBuffer) => new Float64Array(source),
  Uint32Array: (source: ArrayLike<number> | ArrayBuffer) => new Uint32Array(source),
  Uint16Array: (source: ArrayLike<number> | ArrayBuffer) => new Uint16Array(source),
  Uint8Array: (source: ArrayLike<number> | ArrayBuffer) => new Uint8Array(source),
  Uint8ClampedArray: (source: ArrayLike<number> | ArrayBuffer) => new Uint8ClampedArray(source),
  Int32Array: (source: ArrayLike<number> | ArrayBuffer) => new Int32Array(source),
  Int16Array: (source: ArrayLike<number> | ArrayBuffer) => new Int16Array(source),
  Int8Array: (source: ArrayLike<number> | ArrayBuffer) => new Int8Array(source),
} as const;

export type ArrayFormat = keyof typeof ARRAY_MAKERS;

export const arrayFormatOf = (array: NumericTypedArray): ArrayFormat => array[Symbol.toStringTag];

export const makeArray = (
  format: ArrayFormat,
  source: ArrayLike<number> | ArrayBuffer,
): NumericTypedArray => ARRAY_MAKERS[format](source);

export const makeEmptyArray = (source: NumericTypedArray, length: number): NumericTypedArray =>
  makeArray(arrayFormatOf(source), new ArrayBuffer(length * source.BYTES_PER_ELEMENT));
