import {
  NOTHING,
  STEP,
  VEC2_SIZE,
  VEC3_SIZE,
  VEC4_SIZE,
  WHOLE,
  WORD_BYTES,
} from "@effect-three/numbers";
import {
  Array as EffArray,
  Number as EffNumber,
  Option,
  Record as EffRecord,
  String as EffString,
} from "effect";

import { attributeReads } from "./attribute-forms.ts";
import { FIRST_EXTRA_ATTR_LOCATION } from "./vertex-layout.ts";
import type { ExtraVertexAttribute, VertexAttributeFormat } from "./vertex-layout.ts";

/** @hime5 effect-three.renderer.scene-collect-helpers.inst-loc-range */
const INST_LOC_RANGE = { minimum: 12, maximum: 15 } as const;

/** @hime5 effect-three.renderer.scene-collect-helpers.synth-attr-specs */
const SYNTH_ATTR_SPECS: Readonly<
  Record<string, readonly [VertexAttributeFormat, number, string, string, boolean]>
> = {
  float: ["float32", WHOLE, "f32", "float", false],
  vec2: ["float32x2", VEC2_SIZE, "vec2<f32>", "vec2", false],
  vec3: ["float32x3", VEC3_SIZE, "vec3<f32>", "vec3", false],
  vec4: ["float32x4", VEC4_SIZE, "vec4<f32>", "vec4", false],
  int: ["sint32", WHOLE, "i32", "int", true],
  uint: ["uint32", WHOLE, "u32", "uint", true],
  ivec2: ["sint32x2", VEC2_SIZE, "vec2<i32>", "ivec2", true],
  uvec2: ["uint32x2", VEC2_SIZE, "vec2<u32>", "uvec2", true],
  uvec3: ["uint32x3", VEC3_SIZE, "vec3<u32>", "uvec3", true],
};

const makeSyntheticAttr = (name: string, tag: string, loc: number): ExtraVertexAttribute => {
  const [gpuFormat, itemSize, wgslType, glslType, isInteger] = SYNTH_ATTR_SPECS[tag] ?? [
    "float32x3",
    VEC3_SIZE,
    "vec3<f32>",
    "vec3",
    false,
  ];
  return {
    name,
    location: loc,
    itemSize,
    normalized: false,
    stepMode: "vertex",
    meshPerAttribute: 1,
    array: new Float32Array(NOTHING),
    gpuFormat,
    wgslType,
    glslType,
    isInteger,
    byteStride: itemSize * WORD_BYTES,
    version: 0,
    updateRanges: [],
  };
};

const collectExistingAttrSets = (
  extras: readonly ExtraVertexAttribute[],
): Readonly<{ byName: Set<string>; usedLocs: Set<number> }> => {
  const byName = new Set<string>();
  const usedLocs = new Set<number>();
  for (const item of extras) {
    byName.add(item.name);
    usedLocs.add(item.location);
  }
  return { byName, usedLocs };
};

const nextFreeLocation = (usedLocs: ReadonlySet<number>): number => {
  let loc = FIRST_EXTRA_ATTR_LOCATION;
  while (usedLocs.has(loc) || EffNumber.between(INST_LOC_RANGE)(loc)) {
    loc += STEP;
  }
  return loc;
};

const absentAttr = (attr: ExtraVertexAttribute, isComplete: boolean): ExtraVertexAttribute => {
  if (!isComplete) {
    return attr;
  }
  return { ...attr, fallback: Number(EffString.startsWith("color")(attr.name)) };
};

const typedAttr = (
  attr: ExtraVertexAttribute,
  attrTypes: ReadonlyMap<string, string>,
): ExtraVertexAttribute => {
  const wanted = Option.fromUndefinedOr(attrTypes.get(attr.name)).pipe(
    Option.flatMap((tag) => EffRecord.get(SYNTH_ATTR_SPECS, tag)),
  );
  if (Option.isNone(wanted)) {
    return attr;
  }
  const [, itemSize, wgslType, glslType, isInteger] = wanted.value;
  if (glslType === attr.glslType) {
    return attr;
  }
  const reads = attributeReads(attr, { itemSize, wgslType, glslType });
  const stored = {
    itemSize: attr.itemSize,
    wgslType: attr.wgslType,
    glslType: attr.glslType,
    ...reads,
  };
  return { ...attr, itemSize, wgslType, glslType, isInteger, stored };
};

export const buildMergedExtraAttrs = (
  extras: readonly ExtraVertexAttribute[],
  attrTypes: ReadonlyMap<string, string>,
  isComplete = false,
): readonly ExtraVertexAttribute[] => {
  const out = EffArray.map((attr: ExtraVertexAttribute) => typedAttr(attr, attrTypes))(extras);
  const { byName, usedLocs } = collectExistingAttrSets(extras);
  for (const [name, tag] of attrTypes.entries()) {
    if (!byName.has(name)) {
      const loc = nextFreeLocation(usedLocs);
      usedLocs.add(loc);
      out.push(absentAttr(makeSyntheticAttr(name, tag, loc), isComplete));
    }
  }
  return out;
};
