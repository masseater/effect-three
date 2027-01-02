import { NOTHING, STEP } from "@effect-three/numbers";
import { Option, Predicate } from "effect";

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
  BufferPool,
  BufferUpdateRange,
  BufferUsage,
  InterleavedView,
  MutableBufferAttribute,
  MutableInterleavedBuffer,
  NumericTypedArray,
} from "./contract.ts";
import { createBufferAttribute } from "./mutable-attribute.ts";

/** @hime5 effect-three.buffers.interleaved-attribute */
export interface MutableInterleavedAttribute extends MutableBufferAttribute {
  readonly data: MutableInterleavedBuffer;
  readonly offset: number;
}

/** @hime5 effect-three.buffers.packed-copy */
interface PackedCopy {
  readonly revision: number;
  readonly source: NumericTypedArray;
  readonly array: NumericTypedArray;
}

class InterleavedAttributeImpl extends ComponentStore implements MutableInterleavedAttribute {
  public readonly data: MutableInterleavedBuffer;
  public readonly itemSize: number;
  public readonly offset: number;
  public normalized: boolean;
  public gpuType: AttributeNumberKind = "float";
  public readonly updateRanges: readonly BufferUpdateRange[] = [];
  #packed: Option.Option<PackedCopy> = Option.none();
  readonly #events: EventDispatcher<AttributeEvent, MutableBufferAttribute> =
    createEventDispatcher(this);
  public readonly addEventListener = this.#events.addEventListener;
  public readonly hasEventListener = this.#events.hasEventListener;
  public readonly removeEventListener = this.#events.removeEventListener;
  public readonly dispatchEvent = this.#events.dispatchEvent;

  public constructor(
    data: InterleavedView,
    layout: Readonly<{ itemSize: number; offset: number; normalized: boolean }>,
  ) {
    super();
    this.data = data;
    this.itemSize = layout.itemSize;
    this.offset = layout.offset;
    this.normalized = layout.normalized;
  }

  protected slotOf(index: number): number {
    return index * this.data.stride + this.offset;
  }

  protected noteWrite(): this {
    this.data.revision += STEP;
    return this;
  }

  public get array(): NumericTypedArray {
    return this.data.array;
  }

  public set array(values: NumericTypedArray) {
    this.data.array = values;
  }

  public get count(): number {
    return this.data.count;
  }

  public get usage(): BufferUsage {
    return this.data.usage;
  }

  public set usage(usage: BufferUsage) {
    this.data.usage = usage;
  }

  public get dynamic(): boolean {
    return this.data.usage === "dynamic-draw";
  }

  public get stepMode(): AttributeStepMode {
    return this.data.stepMode;
  }

  public get meshPerAttribute(): number {
    return this.data.meshPerAttribute;
  }

  public get version(): number {
    return this.data.version;
  }

  public get needsUpdate(): boolean {
    return this.data.needsUpdate;
  }

  public set needsUpdate(flag: boolean) {
    this.data.needsUpdate = flag;
  }

  public setUsage(usage: BufferUsage): this {
    this.data.setUsage(usage);
    return this;
  }

  public addUpdateRange(start: number, count: number): this {
    this.data.addUpdateRange(start, count);
    return this;
  }

  public clearUpdateRanges(): this {
    this.data.clearUpdateRanges();
    return this;
  }

  public copy(source: AttributeView): this {
    const shared = Math.min(this.count, source.count);
    for (let index = 0; index < shared; index += STEP) {
      this.copyAt(index, source, index);
    }
    return this;
  }

  public copyAt(index: number, source: AttributeView, sourceIndex: number): this {
    for (let component = 0; component < this.itemSize; component += STEP) {
      this.setComponent(index, component, source.getComponent(sourceIndex, component));
    }
    return this;
  }

  public copyArray(values: ArrayLike<number>): this {
    return this.set(values);
  }

  public set(values: ArrayLike<number>, offset = NOTHING): this {
    this.data.set(values, offset);
    return this;
  }

  #pack(): NumericTypedArray {
    const { array, revision } = this.data;
    const known = this.#packed;
    if (Option.isSome(known) && known.value.revision === revision && known.value.source === array) {
      return known.value.array;
    }
    const packed = array.slice(NOTHING, this.count * this.itemSize);
    for (let index = 0; index < this.count; index += STEP) {
      const slot = this.slotOf(index);
      packed.set(array.subarray(slot, slot + this.itemSize), index * this.itemSize);
    }
    this.#packed = Option.some({ revision, source: array, array: packed });
    return packed;
  }

  public clone(pool?: BufferPool): MutableBufferAttribute {
    const { itemSize, offset, normalized } = this;
    if (Predicate.isUndefined(pool)) {
      return createBufferAttribute(this.#pack().slice(NOTHING), itemSize, { normalized });
    }
    const data = pool.copyOf(this.data.uuid, () => this.data.clone(pool));
    return new InterleavedAttributeImpl(data, { itemSize, offset, normalized });
  }

  public toJson(pool?: BufferPool): AttributeRecord {
    const { itemSize, offset, normalized } = this;
    if (Predicate.isUndefined(pool)) {
      const array = [...this.#pack()];
      return { itemSize, type: this.array[Symbol.toStringTag], array, normalized };
    }
    const { uuid } = pool.recordOf(this.data.uuid, () => this.data.toJson(pool));
    return { isInterleavedBufferAttribute: true, itemSize, data: uuid, offset, normalized };
  }

  public toDescriptor(): BufferAttribute {
    return {
      array: this.#pack(),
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

export const createInterleavedBufferAttribute = (
  data: InterleavedView,
  itemSize: number,
  layout: Readonly<{ offset: number; normalized?: boolean }>,
): MutableInterleavedAttribute =>
  new InterleavedAttributeImpl(data, {
    itemSize,
    offset: layout.offset,
    normalized: layout.normalized ?? false,
  });
