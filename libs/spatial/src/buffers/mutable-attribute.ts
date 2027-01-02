import { NOTHING, STEP, WHOLE } from "@effect-three/numbers";

import type { EventDispatcher } from "#/event-dispatcher.ts";
import { createEventDispatcher } from "#/events/index.ts";

import { ComponentStore } from "./component-store.ts";
import type {
  AttributeEvent,
  AttributeNumberKind,
  AttributeRecord,
  AttributeStepMode,
  AttributeView,
  BufferAttribute,
  BufferAttributeInput,
  BufferUpdateRange,
  BufferUsage,
  MutableBufferAttribute,
  NumericTypedArray,
} from "./contract.ts";
import { numberKindCodeOf, usageCodeOf } from "./gl-codes.ts";

/** @hime5 effect-three.geometry.mutable-attribute.options */
export interface BufferAttributeOptions {
  readonly normalized?: boolean;
  readonly usage?: BufferUsage;
  readonly dynamic?: boolean;
  readonly stepMode?: AttributeStepMode;
  readonly meshPerAttribute?: number;
}

class MutableBufferAttributeImpl extends ComponentStore implements MutableBufferAttribute {
  public array: NumericTypedArray;
  public itemSize: number;
  public normalized: boolean;
  public usage: BufferUsage;
  public dynamic: boolean;
  public gpuType: AttributeNumberKind = "float";
  public readonly stepMode: AttributeStepMode;
  public meshPerAttribute: number;
  public version: number = NOTHING;
  #needsUpdate = false;
  readonly #updateRanges: BufferUpdateRange[] = [];
  readonly #events: EventDispatcher<AttributeEvent, MutableBufferAttribute> =
    createEventDispatcher(this);
  public readonly addEventListener = this.#events.addEventListener;
  public readonly hasEventListener = this.#events.hasEventListener;
  public readonly removeEventListener = this.#events.removeEventListener;
  public readonly dispatchEvent = this.#events.dispatchEvent;

  public constructor(array: NumericTypedArray, itemSize: number, options: BufferAttributeOptions) {
    super();
    const usage = options.usage ?? "static-draw";
    this.array = array;
    this.itemSize = itemSize;
    this.normalized = options.normalized ?? false;
    this.usage = usage;
    this.dynamic = options.dynamic ?? usage === "dynamic-draw";
    this.stepMode = options.stepMode ?? "vertex";
    this.meshPerAttribute = options.meshPerAttribute ?? WHOLE;
  }

  protected slotOf(index: number): number {
    return index * this.itemSize;
  }

  protected noteWrite(): this {
    return this;
  }

  public get count(): number {
    return Math.floor(this.array.length / this.itemSize);
  }

  public get needsUpdate(): boolean {
    return this.#needsUpdate;
  }

  public set needsUpdate(flag: boolean) {
    this.#needsUpdate = flag;
    if (flag) {
      this.version += STEP;
    }
  }

  public get updateRanges(): readonly BufferUpdateRange[] {
    return this.#updateRanges;
  }

  public setUsage(usage: BufferUsage): this {
    this.usage = usage;
    this.dynamic = usage === "dynamic-draw";
    return this;
  }

  public clearUpdateRanges(): this {
    this.#updateRanges.length = NOTHING;
    return this;
  }

  public addUpdateRange(start: number, count: number): this {
    this.#updateRanges.push({ start, count });
    return this;
  }

  public copy(source: AttributeView): this {
    this.name = source.name;
    this.array = source.array.slice(NOTHING);
    this.itemSize = source.itemSize;
    this.normalized = source.normalized;
    this.usage = source.usage;
    this.dynamic = source.dynamic;
    this.gpuType = source.gpuType;
    this.meshPerAttribute = source.meshPerAttribute;
    return this;
  }

  public copyAt(index: number, source: AttributeView, sourceIndex: number): this {
    const from = sourceIndex * source.itemSize;
    this.array.set(source.array.subarray(from, from + this.itemSize), this.slotOf(index));
    return this;
  }

  public copyArray(values: ArrayLike<number>): this {
    return this.set(values);
  }

  public set(values: ArrayLike<number>, offset = NOTHING): this {
    this.array.set(values, offset);
    return this;
  }

  public clone(): MutableBufferAttribute {
    const { array, itemSize, stepMode } = this;
    return new MutableBufferAttributeImpl(array, itemSize, { stepMode }).copy(this);
  }

  public toJson(): AttributeRecord {
    const record: AttributeRecord = {
      itemSize: this.itemSize,
      type: this.array[Symbol.toStringTag],
      array: [...this.array],
      normalized: this.normalized,
      name: this.name,
      usage: usageCodeOf(this.usage),
      gpuType: numberKindCodeOf(this.gpuType),
    };
    if (this.stepMode === "vertex") {
      return record;
    }
    return {
      ...record,
      meshPerAttribute: this.meshPerAttribute,
      isInstancedBufferAttribute: true,
    };
  }

  public toDescriptor(): BufferAttribute {
    return {
      array: this.array,
      itemSize: this.itemSize,
      normalized: this.normalized,
      count: this.count,
      usage: this.usage,
      stepMode: this.stepMode,
      dynamic: this.dynamic,
      meshPerAttribute: this.meshPerAttribute,
    };
  }

  public dispose(): void {
    this.dispatchEvent({ type: "dispose" });
  }
}

export const createBufferAttribute = (
  array: NumericTypedArray,
  itemSize: number,
  options: BufferAttributeOptions = {},
): MutableBufferAttribute => new MutableBufferAttributeImpl(array, itemSize, options);

export const createInstancedBufferAttribute = (
  array: NumericTypedArray,
  itemSize: number,
  options: Omit<BufferAttributeOptions, "stepMode"> = {},
): MutableBufferAttribute =>
  new MutableBufferAttributeImpl(array, itemSize, {
    ...options,
    stepMode: "instance",
  });

export const wrapBufferAttribute = (input: BufferAttributeInput): MutableBufferAttribute => {
  const { array, itemSize, ...options } = input;
  return new MutableBufferAttributeImpl(array.slice(NOTHING), itemSize, options);
};
