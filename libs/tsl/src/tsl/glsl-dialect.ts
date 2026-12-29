import { ONE, ZERO } from "@effect-three/core/numbers";
import { Predicate } from "effect";

import type { TslTypeTag } from "#/types.ts";

import type {
  TslAst,
  TslBinaryOp,
  TslBinding,
  TslBindingKind,
  TslBuiltinName,
  TslUnaryOp,
} from "./ast.ts";
import { builtinTargetName } from "./shared-texture.ts";
import { astTypeOf } from "./shared.ts";
import type { ShaderExprDialect } from "./shared.ts";

/** @hime5 effect-three.tsl.glsl.type-names */
const GLSL_TYPES: Readonly<Record<TslTypeTag, string>> = {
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
  void: "void",
};

export const glslType = (tag: TslTypeTag): string => GLSL_TYPES[tag];

const glslUnaryName = (kind: TslUnaryOp): string => {
  if (kind === "inverseSqrt") {
    return "inversesqrt";
  }
  if (kind === "dpdx") {
    return "dFdx";
  }
  if (kind === "dpdy") {
    return "dFdy";
  }
  return kind;
};

const glslBinaryName = (kind: TslBinaryOp): string => {
  if (kind === "atan2") {
    return "atan";
  }
  return kind;
};

const formatGlslBuiltin = (name: TslBuiltinName, key?: string): string => {
  if (name === "globalId") {
    return "gl_GlobalInvocationID";
  }
  if (name === "screenCoordinate") {
    return "gl_FragCoord";
  }
  return builtinTargetName(name, key);
};

const samplerRef = (name: string, kind: string, isVulkan: boolean): string => {
  if (isVulkan) {
    return `${kind}(${name}, ${name}_sampler)`;
  }
  return name;
};

const formatGlslTextureLevel = (
  ast: Extract<TslAst, { readonly op: "texture-level" }>,
  render: (node: TslAst) => string,
  isVulkan: boolean,
): string => {
  if (Predicate.isNotUndefined(ast.layer)) {
    const ref = samplerRef(ast.name, "sampler2DArray", isVulkan);
    return `textureLod(${ref}, vec3(${render(ast.uv)}, float(${render(ast.layer)})), ${render(ast.lod)})`;
  }
  let kind = "sampler2D";
  if (ast.isCube === true) {
    kind = "samplerCube";
  }
  return `textureLod(${samplerRef(ast.name, kind, isVulkan)}, ${render(ast.uv)}, ${render(ast.lod)})`;
};

const formatGlslIntLod = (lod: TslAst | undefined, render: (node: TslAst) => string): string => {
  if (Predicate.isUndefined(lod)) {
    return "0";
  }
  const code = render(lod);
  if (astTypeOf(lod) === "uint") {
    return `int(${code})`;
  }
  return code;
};

const formatGlslTextureLoad = (
  ast: Extract<TslAst, { readonly op: "texture-load" }>,
  render: (node: TslAst) => string,
  isVulkan: boolean,
): string => {
  const lodCode = formatGlslIntLod(ast.lod, render);
  return `texelFetch(${samplerRef(ast.name, "sampler2D", isVulkan)}, ivec2(${render(ast.coord)}), ${lodCode})`;
};

const formatGlslTextureSize = (
  ast: Extract<TslAst, { readonly op: "texture-size" }>,
  render: (node: TslAst) => string,
  isVulkan: boolean,
): string => {
  let raw = `imageSize(${ast.name})`;
  if (ast.isStorage !== true) {
    const lodCode = formatGlslIntLod(ast.lod, render);
    raw = `textureSize(${samplerRef(ast.name, "sampler2D", isVulkan)}, ${lodCode})`;
  }
  if (ast.type === "uvec2") {
    return `uvec2(${raw})`;
  }
  return raw;
};

const formatGlslTextureArray = (
  ast: Extract<TslAst, { readonly op: "texture-array" }>,
  render: (node: TslAst) => string,
  isVulkan: boolean,
): string => {
  const ref = samplerRef(ast.name, "sampler2DArray", isVulkan);
  const coord = `vec3(${render(ast.uv)}, float(${render(ast.layer)}))`;
  if (Predicate.isNotUndefined(ast.lod)) {
    return `textureLod(${ref}, ${coord}, ${render(ast.lod)})`;
  }
  return `texture(${ref}, ${coord})`;
};

const formatGlslTextureCube = (
  ast: Extract<TslAst, { readonly op: "texture-cube" }>,
  render: (node: TslAst) => string,
  isVulkan: boolean,
): string => {
  const ref = samplerRef(ast.name, "samplerCube", isVulkan);
  if (Predicate.isNotUndefined(ast.lod)) {
    return `textureLod(${ref}, ${render(ast.dir)}, ${render(ast.lod)})`;
  }
  return `texture(${ref}, ${render(ast.dir)})`;
};

const makeGlslDialect = (isVulkan: boolean): ShaderExprDialect => ({
  typeName: glslType,
  intSuffix: "",
  formatTexture: (name, uvCode) => `texture(${samplerRef(name, "sampler2D", isVulkan)}, ${uvCode})`,
  formatTextureLevel: (ast, render) => formatGlslTextureLevel(ast, render, isVulkan),
  formatTextureGrad: (ast, render) =>
    `textureGrad(${samplerRef(ast.name, "sampler2D", isVulkan)}, ${render(ast.uv)}, ${render(ast.ddx)}, ${render(ast.ddy)})`,
  formatTextureGather: (ast, render) =>
    `textureGather(${samplerRef(ast.name, "sampler2D", isVulkan)}, ${render(ast.uv)}, ${Math.trunc(ast.component)})`,
  formatTextureLoad: (ast, render) => formatGlslTextureLoad(ast, render, isVulkan),
  formatTextureCompare: (ast, render) =>
    `texture(${samplerRef(ast.name, "sampler2DShadow", isVulkan)}, vec3(${render(ast.uv)}, ${render(ast.ref)}))`,
  formatTextureSize: (ast, render) => formatGlslTextureSize(ast, render, isVulkan),
  formatTextureArray: (ast, render) => formatGlslTextureArray(ast, render, isVulkan),
  formatTextureCube: (ast, render) => formatGlslTextureCube(ast, render, isVulkan),
  formatSelect: (condCode, trueCode, falseCode) =>
    `((${condCode}) ? (${trueCode}) : (${falseCode}))`,
  formatVarying: (name) => name,
  formatBuiltin: formatGlslBuiltin,
  formatShiftCount: (code) => code,
  unaryName: glslUnaryName,
  binaryName: glslBinaryName,
});

/** @hime5 effect-three.tsl.glsl.dialect-es300 */
export const GLSL_ES300_DIALECT: ShaderExprDialect = makeGlslDialect(false);

/** @hime5 effect-three.tsl.glsl.dialect-vulkan */
export const GLSL_VULKAN_DIALECT: ShaderExprDialect = makeGlslDialect(true);

const glslImageFormat = (fmt?: string): string => {
  if (fmt === "rgba32float") {
    return "rgba32f";
  }
  if (fmt === "rgba8unorm") {
    return "rgba8";
  }
  return "rgba16f";
};

const emitGlslUniformArray = (binding: TslBinding, isVulkan: boolean): string => {
  const len = Math.max(ONE, binding.length ?? ONE);
  const elem = glslType(binding.type);
  if (!isVulkan) {
    return `uniform ${elem} ${binding.name}[${len}];`;
  }
  if ((binding.type === "vec4" || binding.type === "mat4") && (binding.length ?? ZERO) > ZERO) {
    return `layout(binding = ${binding.bindingIndex}) uniform ${binding.name}_ubo { ${elem} ${binding.name}[${len}]; };`;
  }
  return `layout(std430, binding = ${binding.bindingIndex}) buffer ${binding.name}_buf { ${elem} ${binding.name}[]; };`;
};

const vulkanTexPrefix = (idx: number): string => `layout(set = 0, binding = ${idx}) uniform`;

/** @hime5 effect-three.tsl.glsl.vulkan-binding-emitters */
const VULKAN_BINDING_EMITTERS: Readonly<Record<TslBindingKind, (binding: TslBinding) => string>> = {
  uniform: (binding) =>
    `layout(binding = ${binding.bindingIndex}) uniform ${binding.name}_ubo { ${glslType(binding.type)} ${binding.name}; };`,
  "uniform-array": (binding) => emitGlslUniformArray(binding, true),
  storage: (binding) =>
    `layout(std430, binding = ${binding.bindingIndex}) buffer ${binding.name}_buf { ${glslType(binding.type)} ${binding.name}[]; };`,
  texture: (binding) => `${vulkanTexPrefix(binding.bindingIndex)} texture2D ${binding.name};`,
  "texture-depth": (binding) =>
    `${vulkanTexPrefix(binding.bindingIndex)} texture2D ${binding.name};`,
  "texture-array": (binding) =>
    `${vulkanTexPrefix(binding.bindingIndex)} texture2DArray ${binding.name};`,
  "texture-cube": (binding) =>
    `${vulkanTexPrefix(binding.bindingIndex)} textureCube ${binding.name};`,
  sampler: (binding) => `${vulkanTexPrefix(binding.bindingIndex)} sampler ${binding.name};`,
  "sampler-comparison": (binding) =>
    `${vulkanTexPrefix(binding.bindingIndex)} samplerShadow ${binding.name};`,
  "storage-texture": (binding) =>
    `layout(binding = ${binding.bindingIndex}, ${glslImageFormat(binding.format)}) writeonly uniform image2D ${binding.name};`,
};

/** @hime5 effect-three.tsl.glsl.es300-binding-emitters */
const ES300_BINDING_EMITTERS: Readonly<Record<TslBindingKind, (binding: TslBinding) => string>> = {
  uniform: (binding) => `uniform ${glslType(binding.type)} ${binding.name};`,
  "uniform-array": (binding) => emitGlslUniformArray(binding, false),
  storage: () => "",
  texture: (binding) => `uniform sampler2D ${binding.name};`,
  "texture-array": (binding) => `uniform sampler2DArray ${binding.name};`,
  "texture-cube": (binding) => `uniform samplerCube ${binding.name};`,
  "texture-depth": (binding) => `uniform sampler2DShadow ${binding.name};`,
  "storage-texture": () => "",
  sampler: () => "",
  "sampler-comparison": () => "",
};

export const emitGlslBinding = (binding: TslBinding, isVulkan: boolean): string => {
  if (isVulkan) {
    return VULKAN_BINDING_EMITTERS[binding.kind](binding);
  }
  return ES300_BINDING_EMITTERS[binding.kind](binding);
};
