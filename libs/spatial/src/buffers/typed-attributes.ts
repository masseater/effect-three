import { Predicate } from "effect";

import type { MutableBufferAttribute } from "./contract.ts";
import { createBufferAttribute } from "./mutable-attribute.ts";
import { makeArray } from "./typed-arrays.ts";
import type { ArrayFormat } from "./typed-arrays.ts";

/** @hime5 effect-three.buffers.component-source */
type ComponentSource = ArrayLike<number> | ArrayBuffer | number;

/** @hime5 effect-three.buffers.typed-attribute-maker */
type TypedAttributeMaker = (
  source: ComponentSource,
  itemSize: number,
  normalized?: boolean,
) => MutableBufferAttribute;

const valuesOf = (source: ComponentSource): ArrayLike<number> | ArrayBuffer => {
  if (Predicate.isNumber(source)) {
    return new Uint8Array(source);
  }
  return source;
};

const attributeOf =
  (format: ArrayFormat): TypedAttributeMaker =>
  (source, itemSize, normalized = false) =>
    createBufferAttribute(makeArray(format, valuesOf(source)), itemSize, { normalized });

export const createInt8BufferAttribute = attributeOf("Int8Array");

export const createUint8BufferAttribute = attributeOf("Uint8Array");

export const createUint8ClampedBufferAttribute = attributeOf("Uint8ClampedArray");

export const createInt16BufferAttribute = attributeOf("Int16Array");

export const createUint16BufferAttribute = attributeOf("Uint16Array");

export const createInt32BufferAttribute = attributeOf("Int32Array");

export const createUint32BufferAttribute = attributeOf("Uint32Array");

export const createFloat16BufferAttribute = attributeOf("Float16Array");

export const createFloat32BufferAttribute = attributeOf("Float32Array");
