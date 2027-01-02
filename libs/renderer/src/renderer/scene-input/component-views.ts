import { denormalizeComponent } from "@effect-three/math/math";
import { LONE_ITEM, NOTHING, STEP } from "@effect-three/numbers";

import type { BufferAttribute } from "#/renderer/contract.ts";

export const isUint8 = (arr: ArrayBufferView): boolean =>
  arr instanceof Uint8Array || arr instanceof Uint8ClampedArray;

export const isInt8 = (arr: ArrayBufferView): boolean => arr instanceof Int8Array;

export const isUint16 = (arr: ArrayBufferView): boolean => arr instanceof Uint16Array;

export const isInt16 = (arr: ArrayBufferView): boolean => arr instanceof Int16Array;

export const isUint32 = (arr: ArrayBufferView): boolean => arr instanceof Uint32Array;

const isInt32 = (arr: ArrayBufferView): boolean => arr instanceof Int32Array;

export const isUnsigned = (arr: ArrayBufferView): boolean =>
  isUint8(arr) || isUint16(arr) || isUint32(arr);

export const isWhole = (arr: ArrayBufferView): boolean =>
  isUnsigned(arr) || isInt8(arr) || isInt16(arr) || isInt32(arr);

export const toUint32View = (arr: BufferAttribute["array"]): Uint32Array => {
  if (arr instanceof Uint32Array) {
    return arr;
  }
  return Uint32Array.from(arr);
};

export const toInt32View = (arr: BufferAttribute["array"]): Int32Array => {
  if (arr instanceof Int32Array) {
    return arr;
  }
  return Int32Array.from(arr);
};

const componentAt = (
  { array, itemSize, normalized }: BufferAttribute,
  item: number,
  axis: number,
): number => {
  let from = item * itemSize;
  if (itemSize > LONE_ITEM) {
    from += axis;
  }
  if (axis >= itemSize && itemSize > LONE_ITEM) {
    return NOTHING;
  }
  const value = array[from] ?? NOTHING;
  if (normalized) {
    return denormalizeComponent(value, array[Symbol.toStringTag]);
  }
  return value;
};

export const floatComponents = (attribute: BufferAttribute, size: number): Float32Array => {
  const { array, itemSize } = attribute;
  if (array instanceof Float32Array && itemSize === size) {
    return array;
  }
  const count = Math.floor(array.length / itemSize);
  const out = new Float32Array(count * size);
  for (let item = 0; item < count; item += STEP) {
    for (let axis = 0; axis < size; axis += STEP) {
      out[item * size + axis] = componentAt(attribute, item, axis);
    }
  }
  return out;
};
