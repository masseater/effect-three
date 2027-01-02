import { BYTE_MAX, FLIPPED, NOTHING, STEP, WHOLE, W_OFFSET, Z_OFFSET } from "@effect-three/numbers";
import { Predicate } from "effect";

import type {
  AttributeStepMode,
  BufferAttribute,
  BufferAttributeInput,
  BufferUpdateRange,
  BufferUsage,
  MutableBufferAttribute,
  NumericTypedArray,
  XyzInput,
  XyzwInput,
} from "#/types.ts";

import { bufferAttribute } from "./mesh-helpers.ts";

/** @hime5 effect-three.geometry.mutable-attribute.int8-max */
const INT8_MAX = 127;

/** @hime5 effect-three.geometry.mutable-attribute.uint16-max */
const UINT16_MAX = 65_535;

/** @hime5 effect-three.geometry.mutable-attribute.int16-max */
const INT16_MAX = 32_767;

/** @hime5 effect-three.geometry.mutable-attribute.uint32-max */
const UINT32_MAX = 4_294_967_295;

/** @hime5 effect-three.geometry.mutable-attribute.int32-max */
const INT32_MAX = 2_147_483_647;

/** @hime5 effect-three.geometry.mutable-attribute.norm-scales */
const NORMALIZATION_SCALES: ReadonlyMap<unknown, number> = new Map<unknown, number>([
  [Uint8Array, BYTE_MAX],
  [Int8Array, INT8_MAX],
  [Uint16Array, UINT16_MAX],
  [Int16Array, INT16_MAX],
  [Uint32Array, UINT32_MAX],
  [Int32Array, INT32_MAX],
]);

/** @hime5 effect-three.geometry.mutable-attribute.options */
export interface BufferAttributeOptions {
  readonly normalized?: boolean;
  readonly usage?: BufferUsage;
  readonly dynamic?: boolean;
  readonly stepMode?: AttributeStepMode;
  readonly meshPerAttribute?: number;
}

const cloneTypedArray = (source: NumericTypedArray): NumericTypedArray => source.slice(NOTHING);

const denormalizeValue = (raw: number, array: NumericTypedArray): number => {
  const scale = NORMALIZATION_SCALES.get(array.constructor);
  if (Predicate.isUndefined(scale)) {
    return raw;
  }
  return Math.max(raw / scale, FLIPPED);
};

const normalizeValue = (value: number, array: NumericTypedArray): number => {
  const scale = NORMALIZATION_SCALES.get(array.constructor);
  if (Predicate.isUndefined(scale)) {
    return value;
  }
  return Math.round(value * scale);
};

const readXyz = (values: XyzInput): readonly [number, number, number] => {
  if ("x" in values) {
    return [values.x, values.y, values.zz];
  }
  return values;
};

const readXyzw = (values: XyzwInput): readonly [number, number, number, number] => {
  if ("x" in values) {
    return [values.x, values.y, values.zz, values.ww];
  }
  return values;
};

class MutableBufferAttributeImpl implements MutableBufferAttribute {
  public array: NumericTypedArray;
  public readonly itemSize: number;
  public normalized: boolean;
  public usage: BufferUsage;
  public dynamic: boolean;
  public readonly stepMode: AttributeStepMode;
  public readonly meshPerAttribute: number;
  public version: number;
  #needsUpdate: boolean;
  readonly #updateRanges: BufferUpdateRange[] = [];

  public constructor(array: NumericTypedArray, itemSize: number, options: BufferAttributeOptions) {
    const usage = options.usage ?? "static-draw";
    this.array = array;
    this.itemSize = itemSize;
    this.normalized = options.normalized ?? false;
    this.usage = usage;
    this.dynamic = options.dynamic ?? usage === "dynamic-draw";
    this.stepMode = options.stepMode ?? "vertex";
    this.meshPerAttribute = options.meshPerAttribute ?? WHOLE;
    this.version = NOTHING;
    this.#needsUpdate = false;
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

  #readSlot(offset: number): number {
    const raw = this.array[offset] ?? NOTHING;
    if (this.normalized) {
      return denormalizeValue(raw, this.array);
    }
    return raw;
  }

  #writeSlot(offset: number, value: number): void {
    if (this.normalized) {
      this.array[offset] = normalizeValue(value, this.array);
      return;
    }
    this.array[offset] = value;
  }

  public setUsage(usage: BufferUsage): MutableBufferAttribute {
    this.usage = usage;
    this.dynamic = usage === "dynamic-draw";
    return this;
  }

  public clearUpdateRanges(): MutableBufferAttribute {
    this.#updateRanges.length = NOTHING;
    return this;
  }

  public addUpdateRange(start: number, count: number): MutableBufferAttribute {
    this.#updateRanges.push({ start, count });
    return this;
  }

  public getX(index: number): number {
    return this.#readSlot(index * this.itemSize);
  }

  public getY(index: number): number {
    return this.#readSlot(index * this.itemSize + STEP);
  }

  public getZ(index: number): number {
    return this.#readSlot(index * this.itemSize + Z_OFFSET);
  }

  public getW(index: number): number {
    return this.#readSlot(index * this.itemSize + W_OFFSET);
  }

  public getComponent(index: number, component: number): number {
    return this.#readSlot(index * this.itemSize + component);
  }

  public setX(index: number, value: number): MutableBufferAttribute {
    this.#writeSlot(index * this.itemSize, value);
    return this;
  }

  public setY(index: number, value: number): MutableBufferAttribute {
    this.#writeSlot(index * this.itemSize + STEP, value);
    return this;
  }

  public setZ(index: number, value: number): MutableBufferAttribute {
    this.#writeSlot(index * this.itemSize + Z_OFFSET, value);
    return this;
  }

  public setW(index: number, value: number): MutableBufferAttribute {
    this.#writeSlot(index * this.itemSize + W_OFFSET, value);
    return this;
  }

  public setXY(index: number, x: number, y: number): MutableBufferAttribute {
    const off = index * this.itemSize;
    this.#writeSlot(off, x);
    this.#writeSlot(off + STEP, y);
    return this;
  }

  public setXYZ(index: number, values: XyzInput): MutableBufferAttribute {
    const [vx, vy, vz] = readXyz(values);
    const off = index * this.itemSize;
    this.#writeSlot(off, vx);
    this.#writeSlot(off + STEP, vy);
    this.#writeSlot(off + Z_OFFSET, vz);
    return this;
  }

  public setXYZW(index: number, values: XyzwInput): MutableBufferAttribute {
    const [vx, vy, vz, vw] = readXyzw(values);
    const off = index * this.itemSize;
    this.#writeSlot(off, vx);
    this.#writeSlot(off + STEP, vy);
    this.#writeSlot(off + Z_OFFSET, vz);
    this.#writeSlot(off + W_OFFSET, vw);
    return this;
  }

  public setComponent(index: number, component: number, value: number): MutableBufferAttribute {
    this.#writeSlot(index * this.itemSize + component, value);
    return this;
  }

  public clone(): MutableBufferAttribute {
    return new MutableBufferAttributeImpl(cloneTypedArray(this.array), this.itemSize, {
      normalized: this.normalized,
      usage: this.usage,
      dynamic: this.dynamic,
      stepMode: this.stepMode,
      meshPerAttribute: this.meshPerAttribute,
    });
  }

  public toDescriptor(): BufferAttribute {
    return bufferAttribute(this.array, this.itemSize, {
      normalized: this.normalized,
      usage: this.usage,
      stepMode: this.stepMode,
      dynamic: this.dynamic,
    });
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
  options: Readonly<{
    normalized?: boolean;
    usage?: BufferUsage;
    dynamic?: boolean;
    meshPerAttribute?: number;
  }> = {},
): MutableBufferAttribute =>
  new MutableBufferAttributeImpl(array, itemSize, {
    ...options,
    stepMode: "instance",
  });

export const wrapBufferAttribute = (input: BufferAttributeInput): MutableBufferAttribute =>
  new MutableBufferAttributeImpl(input.array, input.itemSize, {
    normalized: input.normalized,
    usage: input.usage,
    stepMode: input.stepMode ?? "vertex",
    dynamic: input.dynamic ?? input.usage === "dynamic-draw",
    meshPerAttribute: input.meshPerAttribute ?? WHOLE,
  });
