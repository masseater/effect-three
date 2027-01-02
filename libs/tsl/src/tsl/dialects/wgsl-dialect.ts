import { NOTHING } from "@effect-three/numbers";
import { Predicate } from "effect";

import type {
  TslAst,
  TslBinaryOp,
  TslBinding,
  TslBindingKind,
  TslBuiltinName,
  TslUnaryOp,
} from "#/tsl/ast.ts";
import { builtinTargetName } from "#/tsl/builtin-target.ts";
import type { TslTypeTag } from "#/tsl/contract.ts";
import type { ShaderExprDialect } from "#/tsl/shared.ts";

/** @hime5 effect-three.tsl.wgsl.type-names */
const WGSL_TYPES: Readonly<Record<TslTypeTag, string>> = {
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
  void: "void",
};

export const wgslType = (tag: TslTypeTag): string => WGSL_TYPES[tag];

const wgslUnaryName = (kind: TslUnaryOp): string => {
  if (kind === "dpdy") {
    return "-dpdy";
  }
  return kind;
};

const wgslBinaryName = (kind: TslBinaryOp): string => kind;

const toUnsignedScalar = (code: string, tag: TslTypeTag): string => {
  if (tag === "int") {
    return `u32(${code})`;
  }
  return code;
};

const formatWgslVec2Shift = (code: string, rightTag: TslTypeTag): string => {
  if (rightTag === "uvec2") {
    return code;
  }
  if (rightTag === "ivec2") {
    return `vec2<u32>(${code})`;
  }
  return `vec2<u32>(${toUnsignedScalar(code, rightTag)})`;
};

const formatWgslShiftCount = (
  code: string,
  tags: Readonly<{ left: TslTypeTag; right: TslTypeTag }>,
): string => {
  if (tags.left === "ivec2" || tags.left === "uvec2") {
    return formatWgslVec2Shift(code, tags.right);
  }
  if (tags.left === "uvec3") {
    if (tags.right === "uvec3") {
      return code;
    }
    return `vec3<u32>(${toUnsignedScalar(code, tags.right)})`;
  }
  return toUnsignedScalar(code, tags.right);
};

const formatWgslBuiltin = (name: TslBuiltinName, key?: string): string => {
  if (name === "globalId") {
    return "tsl_global_id";
  }
  if (name === "screenCoordinate") {
    return "tsl_screen_coord";
  }
  return builtinTargetName(name, key);
};

const formatWgslTextureLevel = (
  ast: Extract<TslAst, { readonly op: "texture-level" }>,
  render: (node: TslAst) => string,
): string => {
  if (Predicate.isNotUndefined(ast.layer)) {
    return `textureSampleLevel(${ast.name}, ${ast.name}_sampler, ${render(ast.uv)}, i32(${render(ast.layer)}), ${render(ast.lod)})`;
  }
  return `textureSampleLevel(${ast.name}, ${ast.name}_sampler, ${render(ast.uv)}, ${render(ast.lod)})`;
};

const formatWgslTextureLoad = (
  ast: Extract<TslAst, { readonly op: "texture-load" }>,
  render: (node: TslAst) => string,
): string => {
  let lodCode = "0i";
  if (Predicate.isNotUndefined(ast.lod)) {
    lodCode = render(ast.lod);
  }
  return `textureLoad(${ast.name}, ${render(ast.coord)}, ${lodCode})`;
};

const formatWgslTextureSize = (
  ast: Extract<TslAst, { readonly op: "texture-size" }>,
  render: (node: TslAst) => string,
): string => {
  let expr = `textureDimensions(${ast.name})`;
  if (Predicate.isNotUndefined(ast.lod) && ast.isStorage !== true) {
    expr = `textureDimensions(${ast.name}, ${render(ast.lod)})`;
  }
  if (ast.type === "ivec2") {
    return `vec2<i32>(${expr})`;
  }
  return expr;
};

const formatWgslTextureArray = (
  ast: Extract<TslAst, { readonly op: "texture-array" }>,
  render: (node: TslAst) => string,
): string => {
  const layer = `i32(${render(ast.layer)})`;
  if (Predicate.isNotUndefined(ast.lod)) {
    return `textureSampleLevel(${ast.name}, ${ast.name}_sampler, ${render(ast.uv)}, ${layer}, ${render(ast.lod)})`;
  }
  return `textureSample(${ast.name}, ${ast.name}_sampler, ${render(ast.uv)}, ${layer})`;
};

const formatWgslTextureVolume = (
  ast: Extract<TslAst, { readonly op: "texture-volume" }>,
  render: (node: TslAst) => string,
): string => {
  let lod = "0";
  if (Predicate.isNotUndefined(ast.lod)) {
    lod = render(ast.lod);
  }
  if (ast.isTexel === true) {
    return `textureLoad(${ast.name}, vec3<i32>(${render(ast.uv)}), i32(${lod}))`;
  }
  if (Predicate.isNotUndefined(ast.lod)) {
    return `textureSampleLevel(${ast.name}, ${ast.name}_sampler, ${render(ast.uv)}, ${lod})`;
  }
  return `textureSample(${ast.name}, ${ast.name}_sampler, ${render(ast.uv)})`;
};

const formatWgslTextureCube = (
  ast: Extract<TslAst, { readonly op: "texture-cube" }>,
  render: (node: TslAst) => string,
): string => {
  if (Predicate.isNotUndefined(ast.lod)) {
    return `textureSampleLevel(${ast.name}, ${ast.name}_sampler, ${render(ast.dir)}, ${render(ast.lod)})`;
  }
  return `textureSample(${ast.name}, ${ast.name}_sampler, ${render(ast.dir)})`;
};

const formatWgslTextureCompare = (
  ast: Extract<TslAst, { readonly op: "texture-compare" }>,
  render: (node: TslAst) => string,
): string => {
  let coord = render(ast.uv);
  if (ast.isCube === true && ast.isStored !== true) {
    coord = `(${coord} * vec3<f32>(1.0, -1.0, 1.0))`;
  }
  return `textureSampleCompareLevel(${ast.name}, ${ast.name}_sampler, ${coord}, ${render(ast.ref)})`;
};

/** @hime5 effect-three.tsl.wgsl.dialect */
export const WGSL_DIALECT: ShaderExprDialect = {
  typeName: wgslType,
  intSuffix: "i",
  formatTexture: (name, uvCode) => `textureSample(${name}, ${name}_sampler, ${uvCode})`,
  formatTextureLevel: formatWgslTextureLevel,
  formatTextureGrad: (ast, render) =>
    `textureSampleGrad(${ast.name}, ${ast.name}_sampler, ${render(ast.uv)}, ${render(ast.ddx)}, ${render(ast.ddy)})`,
  formatTextureGather: (ast, render) =>
    `textureGather(${Math.trunc(ast.component)}i, ${ast.name}, ${ast.name}_sampler, ${render(ast.uv)})`,
  formatTextureLoad: formatWgslTextureLoad,
  formatTextureCompare: formatWgslTextureCompare,
  formatTextureSize: formatWgslTextureSize,
  formatTextureArray: formatWgslTextureArray,
  formatTextureVolume: formatWgslTextureVolume,
  formatTextureCube: formatWgslTextureCube,
  formatSelect: (condCode, trueCode, falseCode) => `select(${falseCode}, ${trueCode}, ${condCode})`,
  formatVarying: (name) => name,
  formatBuiltin: formatWgslBuiltin,
  formatShiftCount: formatWgslShiftCount,
  unaryName: wgslUnaryName,
  binaryName: wgslBinaryName,
};

const wgslStorageElement = (binding: TslBinding): string => {
  if (binding.atomic === true) {
    return `atomic<${wgslType(binding.type)}>`;
  }
  return wgslType(binding.type);
};

const emitWgslUniformArray = (prefix: string, binding: TslBinding): string => {
  const elemType = wgslType(binding.type);
  const len = binding.length ?? NOTHING;
  if ((binding.type === "vec4" || binding.type === "mat4") && len > NOTHING) {
    return `${prefix} var<uniform> ${binding.name}: array<${elemType}, ${len}>;`;
  }
  if (len > NOTHING) {
    return `${prefix} var<storage, read> ${binding.name}: array<${elemType}, ${len}>;`;
  }
  return `${prefix} var<storage, read> ${binding.name}: array<${elemType}>;`;
};

/** @hime5 effect-three.tsl.wgsl.binding-emitters */
const WGSL_BINDING_EMITTERS: Readonly<
  Record<TslBindingKind, (prefix: string, binding: TslBinding) => string>
> = {
  uniform: (prefix, binding) =>
    `${prefix} var<uniform> ${binding.name}: ${wgslType(binding.type)};`,
  "uniform-array": emitWgslUniformArray,
  storage: (prefix, binding) =>
    `${prefix} var<storage, read_write> ${binding.name}: array<${wgslStorageElement(binding)}>;`,
  texture: (prefix, binding) => `${prefix} var ${binding.name}: texture_2d<f32>;`,
  "texture-array": (prefix, binding) => `${prefix} var ${binding.name}: texture_2d_array<f32>;`,
  "texture-volume": (prefix, binding) => `${prefix} var ${binding.name}: texture_3d<f32>;`,
  "texture-cube": (prefix, binding) => `${prefix} var ${binding.name}: texture_cube<f32>;`,
  "texture-depth": (prefix, binding) => `${prefix} var ${binding.name}: texture_depth_2d;`,
  "texture-depth-samples": (prefix, binding) =>
    `${prefix} var ${binding.name}: texture_depth_multisampled_2d;`,
  "storage-texture": (prefix, binding) =>
    `${prefix} var ${binding.name}: texture_storage_2d<${binding.format ?? "rgba16float"}, write>;`,
  sampler: (prefix, binding) => `${prefix} var ${binding.name}: sampler;`,
  "sampler-comparison": (prefix, binding) => `${prefix} var ${binding.name}: sampler_comparison;`,
};

export const emitWgslBinding = (binding: TslBinding): string =>
  WGSL_BINDING_EMITTERS[binding.kind](`@group(0) @binding(${binding.bindingIndex})`, binding);
