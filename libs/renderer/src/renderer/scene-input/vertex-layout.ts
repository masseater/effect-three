import {
  NOTHING,
  STEP,
  TWICE,
  VEC2_SIZE,
  VEC4_SIZE,
  WHOLE,
  WORD_BYTES,
} from "@effect-three/numbers";
import {
  Array as EffArray,
  Number as EffNumber,
  Option,
  Order,
  Predicate,
  Record as EffRecord,
} from "effect";

import type { AttributeStepMode, BufferAttribute, BufferGeometry } from "#/renderer/contract.ts";

/** @hime5 effect-three.renderer.vertex-layout.first-extra-loc */
export const FIRST_EXTRA_ATTR_LOCATION = 3;

/** @hime5 effect-three.renderer.vertex-layout.attr-format */
export type VertexAttributeFormat =
  | "float32"
  | "float32x2"
  | "float32x3"
  | "float32x4"
  | "uint32"
  | "uint32x2"
  | "uint32x3"
  | "uint32x4"
  | "sint32"
  | "sint32x2"
  | "sint32x3"
  | "sint32x4"
  | "unorm8x2"
  | "unorm8x4"
  | "unorm16x2"
  | "unorm16x4";

/** @hime5 effect-three.renderer.vertex-layout.gpu-attr-desc */
interface WebGpuVertexAttributeDesc {
  readonly format: VertexAttributeFormat;
  readonly offset: number;
  readonly shaderLocation: number;
}

/** @hime5 effect-three.renderer.vertex-layout.gpu-buf-layout */
export interface WebGpuVertexBufferLayout {
  readonly arrayStride: number;
  readonly stepMode?: AttributeStepMode;
  readonly attributes: readonly WebGpuVertexAttributeDesc[];
}

/** @hime5 effect-three.renderer.vertex-layout.update-range */
export interface AttrUpdateRange {
  readonly start: number;
  readonly count: number;
}

/** @hime5 effect-three.renderer.vertex-layout.extra-binding */
export interface ExtraVertexAttribute {
  readonly name: string;
  readonly location: number;
  readonly itemSize: number;
  readonly normalized: boolean;
  readonly stepMode: AttributeStepMode;
  readonly array: ArrayBufferView;
  readonly gpuFormat: VertexAttributeFormat;
  readonly wgslType: string;
  readonly glslType: string;
  readonly isInteger: boolean;
  readonly byteStride: number;
  readonly version: number;
  readonly updateRanges: readonly AttrUpdateRange[];
  readonly fallback?: number;
}

/** @hime5 effect-three.renderer.vertex-layout.schema */
export interface VertexLayoutSchema {
  readonly key: string;
  readonly extras: readonly ExtraVertexAttribute[];
}

/** @hime5 effect-three.renderer.vertex-layout.standard-names */
const STANDARD_ATTR_NAMES: ReadonlySet<string> = new Set(["position", "normal", "uv"]);

/** @hime5 effect-three.renderer.vertex-layout.float-formats */
const FLOAT_FORMATS: readonly VertexAttributeFormat[] = [
  "float32",
  "float32x2",
  "float32x3",
  "float32x4",
];

/** @hime5 effect-three.renderer.vertex-layout.uint-formats */
const UINT_FORMATS: readonly VertexAttributeFormat[] = [
  "uint32",
  "uint32x2",
  "uint32x3",
  "uint32x4",
];

/** @hime5 effect-three.renderer.vertex-layout.sint-formats */
const SINT_FORMATS: readonly VertexAttributeFormat[] = [
  "sint32",
  "sint32x2",
  "sint32x3",
  "sint32x4",
];

const pickVecFormat = (
  table: readonly VertexAttributeFormat[],
  itemSize: number,
  fallback: VertexAttributeFormat,
): VertexAttributeFormat => table[itemSize - STEP] ?? fallback;

const isFloatArray = (arr: ArrayBufferView): boolean =>
  arr instanceof Float32Array || arr instanceof Float64Array;

const isUint8 = (arr: ArrayBufferView): boolean => arr instanceof Uint8Array;

const isInt8 = (arr: ArrayBufferView): boolean => arr instanceof Int8Array;

const isUint16 = (arr: ArrayBufferView): boolean => arr instanceof Uint16Array;

const isInt16 = (arr: ArrayBufferView): boolean => arr instanceof Int16Array;

const isUint32 = (arr: ArrayBufferView): boolean => arr instanceof Uint32Array;

const floatGpuFormat = (itemSize: number): VertexAttributeFormat =>
  pickVecFormat(FLOAT_FORMATS, itemSize, "float32x4");

const uintGpuFormat = (itemSize: number): VertexAttributeFormat =>
  pickVecFormat(UINT_FORMATS, itemSize, "uint32x4");

const sintGpuFormat = (itemSize: number): VertexAttributeFormat =>
  pickVecFormat(SINT_FORMATS, itemSize, "sint32x4");

const resolveWgslAttrType = (itemSize: number, isInt: boolean, isUnsigned: boolean): string => {
  let scalar = "f32";
  if (isInt) {
    scalar = "i32";
    if (isUnsigned) {
      scalar = "u32";
    }
  }
  if (itemSize === WHOLE) {
    return scalar;
  }
  return `vec${String(itemSize)}<${scalar}>`;
};

const glslScalarName = (isInt: boolean, isUnsigned: boolean): string => {
  if (!isInt) {
    return "float";
  }
  if (isUnsigned) {
    return "uint";
  }
  return "int";
};

const resolveGlslAttrType = (itemSize: number, isInt: boolean, isUnsigned: boolean): string => {
  if (itemSize === WHOLE) {
    return glslScalarName(isInt, isUnsigned);
  }
  let prefix = "";
  if (isInt) {
    prefix = "i";
    if (isUnsigned) {
      prefix = "u";
    }
  }
  return `${prefix}vec${String(itemSize)}`;
};

/** @hime5 effect-three.renderer.vertex-layout.packed-attr */
interface PackedAttrBuffer {
  readonly view: ArrayBufferView;
  readonly gpuFormat: VertexAttributeFormat;
  readonly isInteger: boolean;
  readonly isUnsigned: boolean;
  readonly byteStride: number;
}

const toFloat32View = (arr: BufferAttribute["array"]): Float32Array => {
  if (arr instanceof Float32Array) {
    return arr;
  }
  return Float32Array.from(arr);
};

const toUint32View = (arr: BufferAttribute["array"]): Uint32Array => {
  if (arr instanceof Uint32Array) {
    return arr;
  }
  return Uint32Array.from(arr);
};

const toInt32View = (arr: BufferAttribute["array"]): Int32Array => {
  if (arr instanceof Int32Array) {
    return arr;
  }
  return Int32Array.from(arr);
};

const unorm8Format = (itemSize: number): VertexAttributeFormat => {
  if (itemSize === VEC2_SIZE) {
    return "unorm8x2";
  }
  return "unorm8x4";
};

const unorm16Format = (itemSize: number): VertexAttributeFormat => {
  if (itemSize === VEC2_SIZE) {
    return "unorm16x2";
  }
  return "unorm16x4";
};

const packNormalizedAttr = (arr: BufferAttribute["array"], itemSize: number): PackedAttrBuffer => {
  if (isUint8(arr) && (itemSize === VEC2_SIZE || itemSize === VEC4_SIZE)) {
    return {
      view: arr,
      gpuFormat: unorm8Format(itemSize),
      isInteger: false,
      isUnsigned: true,
      byteStride: itemSize,
    };
  }
  if (isUint16(arr) && (itemSize === VEC2_SIZE || itemSize === VEC4_SIZE)) {
    return {
      view: arr,
      gpuFormat: unorm16Format(itemSize),
      isInteger: false,
      isUnsigned: true,
      byteStride: itemSize * TWICE,
    };
  }
  return {
    view: toFloat32View(arr),
    gpuFormat: floatGpuFormat(itemSize),
    isInteger: false,
    isUnsigned: false,
    byteStride: itemSize * WORD_BYTES,
  };
};

const packIntegerAttr = (arr: BufferAttribute["array"], itemSize: number): PackedAttrBuffer => {
  if (isUint8(arr) || isUint16(arr) || isUint32(arr)) {
    return {
      view: toUint32View(arr),
      gpuFormat: uintGpuFormat(itemSize),
      isInteger: true,
      isUnsigned: true,
      byteStride: itemSize * WORD_BYTES,
    };
  }
  return {
    view: toInt32View(arr),
    gpuFormat: sintGpuFormat(itemSize),
    isInteger: true,
    isUnsigned: false,
    byteStride: itemSize * WORD_BYTES,
  };
};

const normalizeArrayToUpload = (attr: BufferAttribute, itemSize: number): PackedAttrBuffer => {
  if (isFloatArray(attr.array)) {
    return {
      view: toFloat32View(attr.array),
      gpuFormat: floatGpuFormat(itemSize),
      isInteger: false,
      isUnsigned: false,
      byteStride: itemSize * WORD_BYTES,
    };
  }
  if (attr.normalized) {
    return packNormalizedAttr(attr.array, itemSize);
  }
  return packIntegerAttr(attr.array, itemSize);
};

const hasAttrVersion = (
  attr: BufferAttribute,
): attr is BufferAttribute & Readonly<{ version: number }> =>
  "version" in attr && Predicate.isNumber(attr.version);

const hasAttrRanges = (
  attr: BufferAttribute,
): attr is BufferAttribute & Readonly<{ updateRanges: readonly unknown[] }> =>
  "updateRanges" in attr && EffArray.isArray(attr.updateRanges);

const isAttrUpdateRange = Predicate.compose(
  Predicate.isObject,
  (item): item is AttrUpdateRange & typeof item =>
    Predicate.isNumber(item["start"]) && Predicate.isNumber(item["count"]),
);

export const readAttrVersion = (attr: BufferAttribute): number => {
  if (hasAttrVersion(attr)) {
    return attr.version;
  }
  return NOTHING;
};

const readAttrUpdateRanges = (attr: BufferAttribute): readonly AttrUpdateRange[] => {
  if (!hasAttrRanges(attr)) {
    return [];
  }
  const out: AttrUpdateRange[] = [];
  for (const item of attr.updateRanges) {
    if (isAttrUpdateRange(item)) {
      out.push({ start: item.start, count: item.count });
    }
  }
  return out;
};

const collectExtraAttrMap = (geometry: BufferGeometry): Record<string, BufferAttribute> => {
  const merged: Record<string, BufferAttribute> = {};
  for (const [name, attr] of EffRecord.toEntries(geometry.attributes)) {
    if (!STANDARD_ATTR_NAMES.has(name)) {
      merged[name] = attr;
    }
  }
  if (Predicate.isNotUndefined(geometry.extraAttributes)) {
    for (const [name, attr] of EffRecord.toEntries(geometry.extraAttributes)) {
      merged[name] = attr;
    }
  }
  return merged;
};

const buildSingleExtraAttr = (
  name: string,
  attr: BufferAttribute,
  location: number,
): ExtraVertexAttribute => {
  const itemSize = EffNumber.clamp(Math.trunc(attr.itemSize), { minimum: 1, maximum: 4 });
  const packed = normalizeArrayToUpload(attr, itemSize);
  let stepMode: AttributeStepMode = "vertex";
  if (attr.stepMode === "instance") {
    stepMode = "instance";
  }
  return {
    name,
    location,
    itemSize,
    normalized: attr.normalized,
    stepMode,
    array: packed.view,
    gpuFormat: packed.gpuFormat,
    wgslType: resolveWgslAttrType(itemSize, packed.isInteger, packed.isUnsigned),
    glslType: resolveGlslAttrType(itemSize, packed.isInteger, packed.isUnsigned),
    isInteger: packed.isInteger,
    byteStride: packed.byteStride,
    version: readAttrVersion(attr),
    updateRanges: readAttrUpdateRanges(attr),
  };
};

const appendExtraEntry = (
  merged: Readonly<Record<string, BufferAttribute>>,
  name: string,
  location: number,
): Option.Option<ExtraVertexAttribute> => {
  const attr = merged[name];
  if (Predicate.isUndefined(attr)) {
    return Option.none();
  }
  return Option.some(buildSingleExtraAttr(name, attr, location));
};

const collectSortedExtras = (
  merged: Readonly<Record<string, BufferAttribute>>,
): readonly ExtraVertexAttribute[] => {
  const names = EffArray.sort(EffRecord.keys(merged), Order.String);
  const extras: ExtraVertexAttribute[] = [];
  for (let idx = 0; idx < names.length; idx += STEP) {
    const name = names[idx];
    if (Predicate.isNotUndefined(name)) {
      const built = appendExtraEntry(merged, name, FIRST_EXTRA_ATTR_LOCATION + idx);
      if (Option.isSome(built)) {
        extras.push(built.value);
      }
    }
  }
  return extras;
};

export const extractVertexLayoutSchema = (geometry: BufferGeometry): VertexLayoutSchema => {
  const extras = collectSortedExtras(collectExtraAttrMap(geometry));
  const keyParts: string[] = [];
  for (const entry of extras) {
    keyParts.push(`${entry.name}:${entry.gpuFormat}:${entry.stepMode}`);
  }
  return { key: EffArray.join(keyParts, "|"), extras };
};

export const extraGpuVertexBuffers = (
  schema: VertexLayoutSchema,
): readonly WebGpuVertexBufferLayout[] => {
  const out: WebGpuVertexBufferLayout[] = [];
  for (const attr of schema.extras) {
    out.push({
      arrayStride: attr.byteStride,
      stepMode: attr.stepMode,
      attributes: [{ shaderLocation: attr.location, offset: 0, format: attr.gpuFormat }],
    });
  }
  return out;
};

const glSmallIntType = (gl: WebGL2RenderingContext, view: ArrayBufferView): number => {
  if (isUint8(view)) {
    return gl.UNSIGNED_BYTE;
  }
  if (isInt8(view)) {
    return gl.BYTE;
  }
  if (isUint16(view)) {
    return gl.UNSIGNED_SHORT;
  }
  return gl.SHORT;
};

export const glElementTypeForView = (gl: WebGL2RenderingContext, view: ArrayBufferView): number => {
  if (isUint8(view) || isInt8(view) || isUint16(view) || isInt16(view)) {
    return glSmallIntType(gl, view);
  }
  if (isUint32(view)) {
    return gl.UNSIGNED_INT;
  }
  if (view instanceof Int32Array) {
    return gl.INT;
  }
  return gl.FLOAT;
};

export const forEachSyncedExtra = <TTracked>(
  geometry: BufferGeometry,
  trackedList: readonly TTracked[],
  syncOne: (tracked: TTracked, attr: ExtraVertexAttribute) => void,
): BufferGeometry => {
  const latest = extractVertexLayoutSchema(geometry);
  for (let idx = 0; idx < trackedList.length; idx += STEP) {
    const tracked = trackedList[idx];
    const attr = latest.extras[idx];
    if (Predicate.isNotUndefined(tracked) && Predicate.isNotUndefined(attr)) {
      syncOne(tracked, attr);
    }
  }
  return geometry;
};

export const bytesPerElementOfView = (view: ArrayBufferView): number => {
  if (isUint8(view) || isInt8(view)) {
    return WHOLE;
  }
  if (isUint16(view) || isInt16(view)) {
    return VEC2_SIZE;
  }
  return VEC4_SIZE;
};
