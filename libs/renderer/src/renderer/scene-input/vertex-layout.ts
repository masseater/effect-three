import { NOTHING, STEP, VEC2_SIZE, VEC4_SIZE, WHOLE, WORD_BYTES } from "@effect-three/numbers";
import {
  Array as EffArray,
  Number as EffNumber,
  Option,
  Order,
  Predicate,
  Record as EffRecord,
  pipe,
} from "effect";

import type { AttributeStepMode, BufferAttribute, BufferGeometry } from "#/renderer/contract.ts";

import {
  floatComponents,
  isInt16,
  isInt8,
  isUint16,
  isUint32,
  isUint8,
  isUnsigned,
  isWhole,
  toInt32View,
  toUint32View,
} from "./component-views.ts";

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
  | "unorm16x4"
  | "snorm8x2"
  | "snorm8x4"
  | "snorm16x2"
  | "snorm16x4";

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

/** @hime5 effect-three.renderer.vertex-layout.stored-form */
interface StoredForm {
  readonly itemSize: number;
  readonly wgslType: string;
  readonly glslType: string;
  readonly wgslRead: string;
  readonly glslRead: string;
}

/** @hime5 effect-three.renderer.vertex-layout.extra-binding */
export interface ExtraVertexAttribute {
  readonly name: string;
  readonly location: number;
  readonly itemSize: number;
  readonly normalized: boolean;
  readonly stepMode: AttributeStepMode;
  readonly meshPerAttribute: number;
  readonly array: ArrayBufferView;
  readonly gpuFormat: VertexAttributeFormat;
  readonly wgslType: string;
  readonly glslType: string;
  readonly isInteger: boolean;
  readonly byteStride: number;
  readonly version: number;
  readonly updateRanges: readonly AttrUpdateRange[];
  readonly fallback?: number;
  readonly stored?: StoredForm;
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

const floatGpuFormat = (itemSize: number): VertexAttributeFormat =>
  pickVecFormat(FLOAT_FORMATS, itemSize, "float32x4");

const uintGpuFormat = (itemSize: number): VertexAttributeFormat =>
  pickVecFormat(UINT_FORMATS, itemSize, "uint32x4");

const sintGpuFormat = (itemSize: number): VertexAttributeFormat =>
  pickVecFormat(SINT_FORMATS, itemSize, "sint32x4");

const resolveWgslAttrType = (itemSize: number, isInt: boolean, unsigned: boolean): string => {
  let scalar = "f32";
  if (isInt) {
    scalar = "i32";
    if (unsigned) {
      scalar = "u32";
    }
  }
  if (itemSize === WHOLE) {
    return scalar;
  }
  return `vec${String(itemSize)}<${scalar}>`;
};

const glslScalarName = (isInt: boolean, unsigned: boolean): string => {
  if (!isInt) {
    return "float";
  }
  if (unsigned) {
    return "uint";
  }
  return "int";
};

const resolveGlslAttrType = (itemSize: number, isInt: boolean, unsigned: boolean): string => {
  if (itemSize === WHOLE) {
    return glslScalarName(isInt, unsigned);
  }
  let prefix = "";
  if (isInt) {
    prefix = "i";
    if (unsigned) {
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

/** @hime5 effect-three.renderer.vertex-layout.normal-format */
interface NormalizedFormat {
  readonly matches: (arr: ArrayBufferView) => boolean;
  readonly pair: VertexAttributeFormat;
  readonly quad: VertexAttributeFormat;
}

/** @hime5 effect-three.renderer.vertex-layout.normal-formats */
const NORMALIZED_FORMATS: readonly NormalizedFormat[] = [
  { matches: isUint8, pair: "unorm8x2", quad: "unorm8x4" },
  { matches: isInt8, pair: "snorm8x2", quad: "snorm8x4" },
  { matches: isUint16, pair: "unorm16x2", quad: "unorm16x4" },
  { matches: isInt16, pair: "snorm16x2", quad: "snorm16x4" },
];

const normalizedFormat = (
  arr: ArrayBufferView,
  itemSize: number,
): Option.Option<VertexAttributeFormat> => {
  const known = pipe(
    NORMALIZED_FORMATS,
    EffArray.findFirst(({ matches }) => matches(arr)),
  );
  if (itemSize === VEC2_SIZE) {
    return known.pipe(Option.map(({ pair }) => pair));
  }
  if (itemSize === VEC4_SIZE) {
    return known.pipe(Option.map(({ quad }) => quad));
  }
  return Option.none();
};

const packFloatAttr = (attr: BufferAttribute, itemSize: number): PackedAttrBuffer => ({
  view: floatComponents(attr, itemSize),
  gpuFormat: floatGpuFormat(itemSize),
  isInteger: false,
  isUnsigned: false,
  byteStride: itemSize * WORD_BYTES,
});

const packNormalizedAttr = (attr: BufferAttribute, itemSize: number): PackedAttrBuffer => {
  const format = normalizedFormat(attr.array, attr.itemSize);
  if (Option.isNone(format)) {
    return packFloatAttr(attr, itemSize);
  }
  return {
    view: attr.array,
    gpuFormat: format.value,
    isInteger: false,
    isUnsigned: isUnsigned(attr.array),
    byteStride: itemSize * attr.array.BYTES_PER_ELEMENT,
  };
};

const packIntegerAttr = (arr: BufferAttribute["array"], itemSize: number): PackedAttrBuffer => {
  if (isUnsigned(arr)) {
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
  if (!isWhole(attr.array)) {
    return packFloatAttr(attr, itemSize);
  }
  if (attr.normalized) {
    return packNormalizedAttr(attr, itemSize);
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
    meshPerAttribute: attr.meshPerAttribute ?? WHOLE,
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
