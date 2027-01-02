import type { mat3Identity, vec4 } from "@effect-three/math/math";

import type { EventDispatcher } from "#/event-dispatcher.ts";
import type { Mat4Like, Vec3 } from "#/math-types.ts";

export type Mat3 = ReturnType<typeof mat3Identity>;

type Vec4 = ReturnType<typeof vec4>;

/** @hime5 effect-three.types.numeric-typed-array */
export type NumericTypedArray =
  | Float16Array
  | Float32Array
  | Float64Array
  | Uint16Array
  | Uint32Array
  | Int16Array
  | Int32Array
  | Uint8Array
  | Uint8ClampedArray
  | Int8Array;

/** @hime5 effect-three.types.buffer-usage */
export type BufferUsage =
  | "static-draw"
  | "dynamic-draw"
  | "stream-draw"
  | "static-read"
  | "dynamic-read"
  | "stream-read"
  | "static-copy"
  | "dynamic-copy"
  | "stream-copy";

/** @hime5 effect-three.types.attribute-step-mode */
export type AttributeStepMode = "vertex" | "instance";

/** @hime5 effect-three.types.attribute-number-kind */
export type AttributeNumberKind = "float" | "int";

/** @hime5 effect-three.types.buffer-update-range */
export interface BufferUpdateRange {
  readonly start: number;
  readonly count: number;
}

/** @hime5 effect-three.types.buffer-attribute */
export interface BufferAttribute {
  readonly array: NumericTypedArray;
  readonly itemSize: number;
  readonly normalized: boolean;
  readonly count: number;
  readonly usage: BufferUsage;
  readonly stepMode?: AttributeStepMode;
  readonly dynamic?: boolean;
  readonly meshPerAttribute?: number;
}

/** @hime5 effect-three.types.xyz-input */
export type XyzInput = Vec3 | readonly [number, number, number];

/** @hime5 effect-three.types.xyzw-input */
export type XyzwInput = Vec4 | readonly [number, number, number, number];

/** @hime5 effect-three.types.buffer-attribute-input */
export interface BufferAttributeInput {
  readonly array: NumericTypedArray;
  readonly itemSize: number;
  readonly normalized: boolean;
  readonly usage: BufferUsage;
  readonly stepMode?: AttributeStepMode;
  readonly dynamic?: boolean;
  readonly meshPerAttribute?: number;
  readonly toDescriptor?: () => BufferAttribute;
}

/** @hime5 effect-three.types.attribute-record */
export interface AttributeRecord {
  readonly itemSize: number;
  readonly normalized: boolean;
  readonly type?: string;
  readonly array?: readonly number[];
  readonly name?: string;
  readonly usage?: number;
  readonly gpuType?: number;
  readonly meshPerAttribute?: number;
  readonly isInstancedBufferAttribute?: boolean;
  readonly isInterleavedBufferAttribute?: boolean;
  readonly data?: string;
  readonly offset?: number;
}

/** @hime5 effect-three.types.interleaved-record */
export interface InterleavedRecord {
  readonly uuid: string;
  readonly buffer: string;
  readonly type: string;
  readonly stride: number;
  readonly usage?: number;
  readonly meshPerAttribute?: number;
  readonly isInstancedInterleavedBuffer?: boolean;
}

/** @hime5 effect-three.types.buffer-pool */
export interface BufferPool {
  readonly keyOf: (array: NumericTypedArray) => string;
  readonly bytesOf: (array: NumericTypedArray) => ArrayBuffer;
  readonly copyOf: (uuid: string, make: () => MutableInterleavedBuffer) => MutableInterleavedBuffer;
  readonly recordOf: (uuid: string, make: () => InterleavedRecord) => InterleavedRecord;
  readonly records: () => Readonly<Record<string, InterleavedRecord>>;
  readonly words: () => Readonly<Record<string, readonly number[]>>;
}

export type InterleavedView = Readonly<MutableInterleavedBuffer>;

export type AttributeView = Readonly<MutableBufferAttribute>;

/** @hime5 effect-three.types.mutable-interleaved-buffer */
export interface MutableInterleavedBuffer {
  array: NumericTypedArray;
  stride: number;
  count: number;
  usage: BufferUsage;
  version: number;
  revision: number;
  uuid: string;
  meshPerAttribute: number;
  readonly stepMode: AttributeStepMode;
  needsUpdate: boolean;
  readonly updateRanges: readonly BufferUpdateRange[];
  readonly setUsage: (usage: BufferUsage) => MutableInterleavedBuffer;
  readonly addUpdateRange: (start: number, count: number) => MutableInterleavedBuffer;
  readonly clearUpdateRanges: () => MutableInterleavedBuffer;
  readonly copy: (source: InterleavedView) => MutableInterleavedBuffer;
  readonly copyAt: (
    index: number,
    source: InterleavedView,
    sourceIndex: number,
  ) => MutableInterleavedBuffer;
  readonly set: (values: ArrayLike<number>, offset?: number) => MutableInterleavedBuffer;
  readonly clone: (pool?: BufferPool) => MutableInterleavedBuffer;
  readonly toJson: (pool?: BufferPool) => InterleavedRecord;
}

/** @hime5 effect-three.types.component-access */
export interface ComponentAccess {
  readonly itemSize: number;
  readonly count: number;
  readonly getX: (index: number) => number;
  readonly getY: (index: number) => number;
  readonly getZ: (index: number) => number;
  readonly getW: (index: number) => number;
  readonly getComponent: (index: number, component: number) => number;
  readonly setX: (index: number, value: number) => this;
  readonly setY: (index: number, value: number) => this;
  readonly setZ: (index: number, value: number) => this;
  readonly setW: (index: number, value: number) => this;
  readonly setXY: (index: number, x: number, y: number) => this;
  readonly setXYZ: (index: number, values: XyzInput) => this;
  readonly setXYZW: (index: number, values: XyzwInput) => this;
  readonly setComponent: (index: number, component: number, value: number) => this;
  readonly applyMatrix3: (mat: Mat3) => this;
  readonly applyMatrix4: (mat: Mat4Like) => this;
  readonly applyNormalMatrix: (mat: Mat3) => this;
  readonly transformDirection: (mat: Mat4Like) => this;
}

/** @hime5 effect-three.types.attribute-event */
export interface AttributeEvent {
  readonly type: string;
}

/** @hime5 effect-three.types.mutable-buffer-attribute */
export interface MutableBufferAttribute
  extends ComponentAccess, EventDispatcher<AttributeEvent, MutableBufferAttribute> {
  name: string;
  array: NumericTypedArray;
  normalized: boolean;
  usage: BufferUsage;
  dynamic: boolean;
  gpuType: AttributeNumberKind;
  readonly stepMode: AttributeStepMode;
  readonly meshPerAttribute: number;
  version: number;
  needsUpdate: boolean;
  readonly updateRanges: readonly BufferUpdateRange[];
  readonly setUsage: (usage: BufferUsage) => MutableBufferAttribute;
  readonly clearUpdateRanges: () => MutableBufferAttribute;
  readonly addUpdateRange: (start: number, count: number) => MutableBufferAttribute;
  readonly copy: (source: AttributeView) => MutableBufferAttribute;
  readonly copyAt: (
    index: number,
    source: AttributeView,
    sourceIndex: number,
  ) => MutableBufferAttribute;
  readonly copyArray: (values: ArrayLike<number>) => MutableBufferAttribute;
  readonly set: (values: ArrayLike<number>, offset?: number) => MutableBufferAttribute;
  readonly clone: (pool?: BufferPool) => MutableBufferAttribute;
  readonly toJson: (pool?: BufferPool) => AttributeRecord;
  readonly toDescriptor: () => BufferAttribute;
  readonly dispose: () => void;
}
