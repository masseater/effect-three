import { emitGlslMaterialExpr, emitWgslExpr } from "@effect-three/tsl/tsl";
import { Array as EffArray, Option, Predicate, pipe } from "effect";

import { wgslBlend } from "#/renderer/material-hooks/index.ts";
import type {
  TslAstParam,
  VaryingBlend,
  VaryingSourceKind,
} from "#/renderer/material-hooks/index.ts";
import type { ExtraVertexAttribute } from "#/renderer/scene-input/index.ts";
import type { UserTextureBinding, UserUniformBinding } from "#/renderer/surface-nodes/index.ts";
import { hasShaderIdent } from "#/renderer/surface-nodes/index.ts";

export { hasShaderIdent } from "#/renderer/surface-nodes/index.ts";
export { normalizeMaterialInput } from "#/renderer/targets/index.ts";
export type { ExtraVertexAttribute, VertexLayoutSchema } from "#/renderer/scene-input/index.ts";
export { buildMergedExtraAttrs } from "#/renderer/scene-input/index.ts";
export { writtenNodes } from "./written-outputs.ts";
export { viewportKindOf } from "#/renderer/viewport-textures.ts";

/** @hime5 effect-three.renderer.material-aliases.custom-varying */
export interface CustomVaryingSpec {
  readonly name: string;
  readonly location: number;
  readonly wgslType: string;
  readonly glslType: string;
  readonly isInteger: boolean;
  readonly sourceKind: VaryingSourceKind;
  readonly wgslSourceExpr: string;
  readonly glslSourceExpr: string;
  readonly blend: VaryingBlend;
}

/** @hime5 effect-three.renderer.material-aliases.tsl-resources */
export interface MaterialTslResources {
  readonly userUniforms: readonly UserUniformBinding[];
  readonly userTextures: readonly UserTextureBinding[];
  readonly vertHasUniforms: boolean;
  readonly fragHasUniforms: boolean;
  readonly vertTexNames: ReadonlySet<string>;
  readonly fragTexNames: ReadonlySet<string>;
  readonly extraVertAttrs: readonly ExtraVertexAttribute[];
  readonly varyings: readonly CustomVaryingSpec[];
}

export const emptyMaterialTslResources = (
  extras: readonly ExtraVertexAttribute[],
): MaterialTslResources => ({
  userUniforms: [],
  userTextures: [],
  vertHasUniforms: false,
  fragHasUniforms: false,
  vertTexNames: new Set<string>(),
  fragTexNames: new Set<string>(),
  extraVertAttrs: extras,
  varyings: [],
});

/** @hime5 effect-three.renderer.material-aliases.wgsl-type-table */
export const TSL_TO_WGSL_TYPE: Readonly<Record<string, string>> = {
  float: "f32",
  int: "i32",
  uint: "u32",
  bool: "bool",
  vec2: "vec2<f32>",
  vec3: "vec3<f32>",
  vec4: "vec4<f32>",
  ivec2: "vec2<i32>",
  uvec2: "vec2<u32>",
  uvec3: "vec3<u32>",
  mat3: "mat3x3<f32>",
  mat4: "mat4x4<f32>",
};

/** @hime5 effect-three.renderer.material-aliases.glsl-type-table */
export const TSL_TO_GLSL_TYPE: Readonly<Record<string, string>> = {
  float: "float",
  int: "int",
  uint: "uint",
  bool: "bool",
  vec2: "vec2",
  vec3: "vec3",
  vec4: "vec4",
  ivec2: "ivec2",
  uvec2: "uvec2",
  uvec3: "uvec3",
  mat3: "mat3",
  mat4: "mat4",
};

/** @hime5 effect-three.renderer.material-aliases.wgsl-inst-inputs */
const WGSL_INSTANCE_MATRIX_INPUTS: readonly string[] = [
  "  @location(12) aInstMat0: vec4<f32>,",
  "  @location(13) aInstMat1: vec4<f32>,",
  "  @location(14) aInstMat2: vec4<f32>,",
  "  @location(15) aInstMat3: vec4<f32>,",
];

const boundAttrs = (extras: readonly ExtraVertexAttribute[]): readonly ExtraVertexAttribute[] =>
  pipe(
    extras,
    EffArray.filter(({ fallback }) => Predicate.isUndefined(fallback)),
  );

const attrSource = (attr: ExtraVertexAttribute): string => {
  const { name, wgslType, fallback, stored } = attr;
  if (Predicate.isUndefined(fallback)) {
    return (stored ?? { wgslRead: `inVert.${name}` }).wgslRead;
  }
  return `${wgslType}(${String(fallback)})`;
};

export const wgslExtraVertInputs = (
  extras: readonly ExtraVertexAttribute[],
  hasInstanceMatrix: boolean,
): readonly string[] => {
  const out: string[] = [];
  for (const attr of boundAttrs(extras)) {
    const { wgslType } = attr.stored ?? attr;
    out.push(`  @location(${String(attr.location)}) ${attr.name}: ${wgslType},`);
  }
  if (hasInstanceMatrix) {
    out.push(...WGSL_INSTANCE_MATRIX_INPUTS);
  }
  return out;
};

export const wgslVertexAttrLocals = (
  extras: readonly ExtraVertexAttribute[],
  corpus: string,
): readonly string[] => {
  const out: string[] = [];
  for (const attr of extras) {
    if (hasShaderIdent(corpus, attr.name)) {
      out.push(`  let ${attr.name} = ${attrSource(attr)};`);
    }
  }
  return out;
};

export const wgslVaryingStructFields = (
  varyings: readonly CustomVaryingSpec[],
): readonly string[] => {
  const out: string[] = [
    "  @location(0) vWorldPos: vec3<f32>,",
    "  @location(1) vNormal: vec3<f32>,",
    "  @location(2) vUv: vec2<f32>,",
    "  @location(3) vLocalPos: vec3<f32>,",
  ];
  for (const item of varyings) {
    out.push(
      `  ${wgslBlend(item)}@location(${String(item.location)}) ${item.name}: ${item.wgslType},`,
    );
  }
  return out;
};

export const wgslVaryingAssignLines = (
  varyings: readonly CustomVaryingSpec[],
): readonly string[] => {
  const out: string[] = [];
  for (const item of varyings) {
    out.push(`  outVert.${item.name} = ${item.wgslSourceExpr};`);
  }
  return out;
};

export const wgslFragVaryingLocals = (
  varyings: readonly CustomVaryingSpec[],
): readonly string[] => {
  const out: string[] = [
    "  let fragCoord = inFrag.fragCoord;",
    "  let vWorldPos = inFrag.vWorldPos;",
    "  let vNormal = inFrag.vNormal;",
    "  let vUv = inFrag.vUv;",
    "  let vLocalPos = inFrag.vLocalPos;",
  ];
  for (const item of varyings) {
    out.push(`  let ${item.name} = inFrag.${item.name};`);
  }
  return out;
};

export const isIntTypeTag = (tag: string): boolean =>
  tag === "int" || tag === "uint" || tag === "ivec2" || tag === "uvec2" || tag === "uvec3";

export const resolveAttrVaryingSpec = (
  spec: Readonly<{ name: string; tag: string; loc: number }>,
  matched: ExtraVertexAttribute | undefined,
): CustomVaryingSpec => {
  if (Predicate.isNotUndefined(matched)) {
    const { wgslType, glslType, isInteger } = matched;
    return {
      name: spec.name,
      location: spec.loc,
      wgslType,
      glslType,
      isInteger,
      sourceKind: "attribute",
      wgslSourceExpr: attrSource(matched),
      glslSourceExpr: spec.name,
      blend: Option.none(),
    };
  }
  return {
    name: spec.name,
    location: spec.loc,
    wgslType: TSL_TO_WGSL_TYPE[spec.tag] ?? "vec3<f32>",
    glslType: TSL_TO_GLSL_TYPE[spec.tag] ?? "vec3",
    isInteger: isIntTypeTag(spec.tag),
    sourceKind: "attribute",
    wgslSourceExpr: `inVert.${spec.name}`,
    glslSourceExpr: spec.name,
    blend: Option.none(),
  };
};

export const resolveExplicitVaryingSpec = (
  name: string,
  info: Readonly<{
    type: string;
    source: Option.Option<TslAstParam>;
    blend: VaryingBlend;
  }>,
  loc: number,
): CustomVaryingSpec => {
  const wgslType = TSL_TO_WGSL_TYPE[info.type] ?? "vec3<f32>";
  const glslType = TSL_TO_GLSL_TYPE[info.type] ?? "vec3";
  let wgslSrc = `${wgslType}(0)`;
  let glslSrc = `${glslType}(0)`;
  if (Option.isSome(info.source)) {
    wgslSrc = emitWgslExpr(info.source.value);
    glslSrc = emitGlslMaterialExpr(info.source.value);
  }
  return {
    name,
    location: loc,
    wgslType,
    glslType,
    isInteger: isIntTypeTag(info.type),
    sourceKind: "varying",
    wgslSourceExpr: wgslSrc,
    glslSourceExpr: glslSrc,
    blend: info.blend,
  };
};
