import { NOTHING, STEP, WHOLE } from "@effect-three/numbers";

import { Identified } from "#/identified.ts";

import { createBufferPool } from "./buffer-pool.ts";
import type {
  AttributeStepMode,
  BufferUpdateRange,
  BufferUsage,
  InterleavedRecord,
  InterleavedView,
  MutableInterleavedBuffer,
  NumericTypedArray,
} from "./contract.ts";
import { usageCodeOf } from "./gl-codes.ts";
import { arrayFormatOf, makeArray } from "./typed-arrays.ts";

class InterleavedBufferImpl extends Identified implements MutableInterleavedBuffer {
  public array: NumericTypedArray;
  public stride: number;
  public count: number;
  public usage: BufferUsage = "static-draw";
  public version: number = NOTHING;
  public revision: number = NOTHING;
  public readonly stepMode: AttributeStepMode;
  public meshPerAttribute: number;
  #needsUpdate = false;
  readonly #updateRanges: BufferUpdateRange[] = [];

  public constructor(
    array: NumericTypedArray,
    stride: number,
    steps: Readonly<{ stepMode: AttributeStepMode; meshPerAttribute: number }>,
  ) {
    super();
    this.array = array;
    this.stride = stride;
    this.count = Math.floor(array.length / stride);
    this.stepMode = steps.stepMode;
    this.meshPerAttribute = steps.meshPerAttribute;
  }

  public get needsUpdate(): boolean {
    return this.#needsUpdate;
  }

  public set needsUpdate(flag: boolean) {
    this.#needsUpdate = flag;
    if (flag) {
      this.version += STEP;
      this.revision += STEP;
    }
  }

  public get updateRanges(): readonly BufferUpdateRange[] {
    return this.#updateRanges;
  }

  public setUsage(usage: BufferUsage): this {
    this.usage = usage;
    return this;
  }

  public addUpdateRange(start: number, count: number): this {
    this.#updateRanges.push({ start, count });
    return this;
  }

  public clearUpdateRanges(): this {
    this.#updateRanges.length = NOTHING;
    return this;
  }

  public copy(source: InterleavedView): this {
    this.array = source.array.slice(NOTHING);
    this.count = source.count;
    this.stride = source.stride;
    this.usage = source.usage;
    this.meshPerAttribute = source.meshPerAttribute;
    this.revision += STEP;
    return this;
  }

  public copyAt(index: number, source: InterleavedView, sourceIndex: number): this {
    const from = sourceIndex * source.stride;
    return this.set(source.array.subarray(from, from + this.stride), index * this.stride);
  }

  public set(values: ArrayLike<number>, offset = NOTHING): this {
    this.array.set(values, offset);
    this.revision += STEP;
    return this;
  }

  public clone(pool = createBufferPool()): MutableInterleavedBuffer {
    const array = makeArray(arrayFormatOf(this.array), pool.bytesOf(this.array));
    return new InterleavedBufferImpl(array, this.stride, this).setUsage(this.usage);
  }

  public toJson(pool = createBufferPool()): InterleavedRecord {
    pool.bytesOf(this.array);
    const record: InterleavedRecord = {
      uuid: this.uuid,
      buffer: pool.keyOf(this.array),
      type: this.array[Symbol.toStringTag],
      stride: this.stride,
      usage: usageCodeOf(this.usage),
    };
    if (this.stepMode === "vertex") {
      return record;
    }
    return {
      ...record,
      isInstancedInterleavedBuffer: true,
      meshPerAttribute: this.meshPerAttribute,
    };
  }
}

export const createInterleavedBuffer = (
  array: NumericTypedArray,
  stride: number,
): MutableInterleavedBuffer =>
  new InterleavedBufferImpl(array, stride, { stepMode: "vertex", meshPerAttribute: WHOLE });

export const createInstancedInterleavedBuffer = (
  array: NumericTypedArray,
  stride: number,
  meshPerAttribute: number = WHOLE,
): MutableInterleavedBuffer =>
  new InterleavedBufferImpl(array, stride, { stepMode: "instance", meshPerAttribute });
