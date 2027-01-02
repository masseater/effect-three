import { LONE_ITEM, VEC2_SIZE, VEC3_SIZE } from "@effect-three/numbers";
import { Option, Record as EffRecord, String as EffString, pipe } from "effect";

import type { ExtraVertexAttribute } from "./vertex-layout.ts";

type TypedForm = Pick<ExtraVertexAttribute, "glslType" | "itemSize" | "wgslType">;

type StoredSize = Pick<ExtraVertexAttribute, "itemSize" | "name">;

/** @hime5 effect-three.renderer.attribute-forms.spelling */
interface Spelling {
  readonly read: string;
  readonly type: string;
  readonly scalar: string;
  readonly vector: string;
}

/** @hime5 effect-three.renderer.attribute-forms.axes */
const AXES = "xyzw";

/** @hime5 effect-three.renderer.attribute-forms.whole-types */
const WHOLE_TYPES: Readonly<Record<string, Readonly<{ wgsl: string; glsl: string }>>> = {
  ivec2: { wgsl: "i32", glsl: "int" },
  uvec2: { wgsl: "u32", glsl: "uint" },
  uvec3: { wgsl: "u32", glsl: "uint" },
};

/** @hime5 effect-three.renderer.attribute-forms.vectors */
const GLSL_VECTORS: Readonly<Record<string, string>> = { int: "ivec", uint: "uvec" };

const scalarsOf = ({ glslType }: TypedForm): Readonly<{ wgsl: string; glsl: string }> =>
  Option.getOrElse(EffRecord.get(WHOLE_TYPES, glslType), () => ({ wgsl: "f32", glsl: "float" }));

const padding = (from: number, to: number): string => {
  if (from === to) {
    return "";
  }
  if (to === VEC3_SIZE) {
    return ", 0";
  }
  if (from === VEC2_SIZE) {
    return ", 0, 1";
  }
  return ", 1";
};

const spelled = (from: number, to: number, form: Spelling): string => {
  const { type, scalar, vector, read } = form;
  if (from === LONE_ITEM) {
    return `${type}(${scalar}(${read}))`;
  }
  if (from > to) {
    return `${type}(${read}.${pipe(AXES, EffString.takeLeft(to))})`;
  }
  return `${type}(${vector}(${read})${padding(from, to)})`;
};

export const attributeReads = (
  { itemSize, name }: StoredSize,
  wanted: TypedForm,
): Readonly<{ wgslRead: string; glslRead: string }> => {
  const { wgsl, glsl } = scalarsOf(wanted);
  const size = String(itemSize);
  return {
    wgslRead: spelled(itemSize, wanted.itemSize, {
      type: wanted.wgslType,
      scalar: wgsl,
      vector: `vec${size}<${wgsl}>`,
      read: `inVert.${name}`,
    }),
    glslRead: spelled(itemSize, wanted.itemSize, {
      type: wanted.glslType,
      scalar: glsl,
      vector: `${GLSL_VECTORS[glsl] ?? "vec"}${size}`,
      read: `${name}Stored`,
    }),
  };
};
