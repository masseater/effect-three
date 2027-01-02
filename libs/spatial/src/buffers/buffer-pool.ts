import { createUuid } from "@effect-three/math/math";
import { NOTHING } from "@effect-three/numbers";
import { Record as EffRecord } from "effect";

import type {
  BufferPool,
  InterleavedRecord,
  MutableInterleavedBuffer,
  NumericTypedArray,
} from "./contract.ts";

const wordsOf = (bytes: ArrayBuffer): readonly number[] => [...new Uint32Array(bytes)];

export const createBufferPool = (): BufferPool => {
  const keys = new Map<ArrayBufferLike, string>();
  const buffers = new Map<string, ArrayBuffer>();
  const copies = new Map<string, MutableInterleavedBuffer>();
  const records = new Map<string, InterleavedRecord>();
  const keyOf = ({ buffer, byteOffset, byteLength }: NumericTypedArray): string => {
    const key = keys.getOrInsertComputed(buffer, () => createUuid(Math.random));
    if (byteOffset === NOTHING && byteLength === buffer.byteLength) {
      return key;
    }
    return `${key}:${String(byteOffset)}:${String(byteLength)}`;
  };
  return {
    keyOf,
    bytesOf: (array) =>
      buffers.getOrInsertComputed(keyOf(array), () => array.slice(NOTHING).buffer),
    copyOf: (uuid, make) => copies.getOrInsertComputed(uuid, make),
    recordOf: (uuid, make) => records.getOrInsertComputed(uuid, make),
    records: () => EffRecord.fromEntries(records),
    words: () => EffRecord.map(wordsOf)(EffRecord.fromEntries(buffers)),
  };
};
