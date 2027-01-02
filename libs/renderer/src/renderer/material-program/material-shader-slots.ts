import { NO_ITEMS, STEP, WHOLE, X_OFFSET } from "@effect-three/numbers";
import { Option, Predicate } from "effect";

import type { TslHookInput } from "#/renderer/contract.ts";
import type { LightLayout } from "#/renderer/frame-state/index.ts";
import type { HookStage } from "#/renderer/material-hooks/index.ts";
import {
  glslReadHelpers,
  glslReadType,
  wgslReadHelpers,
  wgslReadType,
} from "#/renderer/material-hooks/index.ts";
import type {
  CustomLightNodeSpec,
  UserTextureBinding,
  UserUniformBinding,
} from "#/renderer/surface-nodes/index.ts";
import type { CoordinateSystemKind, MaterialDescriptor, ToneMappingKind } from "#/types.ts";

import { TSL_TO_GLSL_TYPE, TSL_TO_WGSL_TYPE, hasShaderIdent } from "./material-tsl-aliases.ts";
import type { MaterialTslResources } from "./material-tsl-aliases.ts";
import type { WrittenOutput } from "./written-outputs.ts";

export { finishGlslBody, finishWgslBody } from "#/renderer/material-hooks/index.ts";

/** @hime5 effect-three.renderer.material-slots.vert-ctx */
export interface VertCompileContext {
  readonly material: MaterialDescriptor;
  readonly coord: CoordinateSystemKind;
  readonly hasInstanceMatrix: boolean;
  readonly fullscreenQuad: boolean;
  readonly resources: MaterialTslResources;
}

/** @hime5 effect-three.renderer.material-slots.frag-ctx */
export interface FragCompileContext {
  readonly material: MaterialDescriptor;
  readonly toneMapping: ToneMappingKind;
  readonly lightLayout: LightLayout;
  readonly outputs: readonly WrittenOutput[];
  readonly sceneFogNode?: TslHookInput;
  readonly lightShadowNodes?: readonly CustomLightNodeSpec[];
  readonly customLightNodes?: readonly CustomLightNodeSpec[];
  readonly coord: CoordinateSystemKind;
  readonly resources: MaterialTslResources;
}

/** @hime5 effect-three.renderer.material-slots.placed-vertex */
export interface PlacedVertexPlan {
  readonly ctx: Omit<VertCompileContext, "fullscreenQuad">;
  readonly rawLines: readonly string[];
  readonly isShadow: boolean;
  readonly scope: (corpus: string) => MaterialTslResources;
}

/** @hime5 effect-three.renderer.material-slots.slot-type-map */
const WGSL_SLOT_TYPE_MAP: Readonly<Record<string, string>> = {
  mat4: "mat4x4<f32>",
  mat3: "mat3x3<f32>",
  int: "vec4<i32>",
  ivec2: "vec4<i32>",
  uint: "vec4<u32>",
  bool: "vec4<u32>",
  uvec2: "vec4<u32>",
  uvec3: "vec4<u32>",
};

/** @hime5 effect-three.renderer.material-slots.unpack-suffix-map */
const WGSL_UNPACK_SUFFIX_MAP: Readonly<Record<string, string>> = {
  float: ".x",
  int: ".x",
  uint: ".x",
  vec2: ".xy",
  ivec2: ".xy",
  uvec2: ".xy",
  vec3: ".xyz",
  uvec3: ".xyz",
};

/** @hime5 effect-three.renderer.material-slots.glsl-tex-type-map */
const GLSL_TEX_TYPE_MAP: Readonly<Record<string, string>> = {
  "2d": "sampler2D",
  "2d-array": "highp sampler2DArray",
  "3d": "highp sampler3D",
  cube: "samplerCube",
  "depth-compare": "highp sampler2DShadow",
  "cube-compare": "highp samplerCubeShadow",
};

const wgslUniformFieldLine = (entry: UserUniformBinding): string => {
  const slot = WGSL_SLOT_TYPE_MAP[entry.type] ?? "vec4<f32>";
  if (Predicate.isNotUndefined(entry.length)) {
    return `  _u_${entry.name}: array<${slot}, ${String(entry.length)}>,`;
  }
  return `  _u_${entry.name}: ${slot},`;
};

const wgslArrayUnpackLines = (entry: UserUniformBinding, ref: string): readonly string[] => {
  if (entry.type === "vec4" || entry.type === "mat3" || entry.type === "mat4") {
    return [`  let ${entry.name} = ${ref};`];
  }
  const elemType = TSL_TO_WGSL_TYPE[entry.type] ?? "f32";
  const idxVar = `_ai_${entry.name}`;
  const len = String(entry.length ?? WHOLE);
  let extract = `${ref}[${idxVar}]${WGSL_UNPACK_SUFFIX_MAP[entry.type] ?? ""}`;
  if (entry.type === "bool") {
    extract = `(${ref}[${idxVar}].x != 0u)`;
  }
  return [
    `  var ${entry.name}: array<${elemType}, ${len}>;`,
    `  for (var ${idxVar}: u32 = 0u; ${idxVar} < ${len}u; ${idxVar} = ${idxVar} + 1u) { ${entry.name}[${idxVar}] = ${extract}; }`,
  ];
};

const wgslUniformUnpackLines = (entry: UserUniformBinding): readonly string[] => {
  const ref = `uUserUniforms._u_${entry.name}`;
  if (Predicate.isNotUndefined(entry.length)) {
    return wgslArrayUnpackLines(entry, ref);
  }
  if (entry.type === "bool") {
    return [`  let ${entry.name} = (${ref}.x != 0u);`];
  }
  return [`  let ${entry.name} = ${ref}${WGSL_UNPACK_SUFFIX_MAP[entry.type] ?? ""};`];
};

const isCompareKind = (kind: UserTextureBinding["kind"]): boolean =>
  kind === "depth-compare" || kind === "cube-compare";

/** @hime5 effect-three.renderer.material-shader-slots.wgsl-texture-types */
const WGSL_TEXTURE_TYPES: Readonly<Record<Exclude<UserTextureBinding["kind"], "storage">, string>> =
  {
    "2d": "texture_2d<f32>",
    "2d-array": "texture_2d_array<f32>",
    "3d": "texture_3d<f32>",
    cube: "texture_cube<f32>",
    "cube-compare": "texture_depth_cube",
    "depth-compare": "texture_depth_2d",
  };

const wgslTextureDeclType = (tex: UserTextureBinding): string => {
  const { kind } = tex;
  if (kind === "storage") {
    return `texture_storage_2d<${tex.storageFormat ?? "rgba16float"}, write>`;
  }
  if (tex.isDepthSampled === true) {
    if (kind === "cube") {
      return WGSL_TEXTURE_TYPES["cube-compare"];
    }
    return WGSL_TEXTURE_TYPES["depth-compare"];
  }
  return Option.getOrElse(wgslReadType(tex), () => WGSL_TEXTURE_TYPES[kind]);
};

const wgslDepthSamples = (name: string, place: string): readonly string[] => [
  `fn _sampleDepth_${name}(uv: ${place}) -> vec4<f32> { return vec4<f32>(textureSampleLevel(${name}, ${name}_sampler, uv, 0)); }`,
  `fn _sampleDepthLod_${name}(uv: ${place}, lod: f32) -> vec4<f32> { return vec4<f32>(textureSampleLevel(${name}, ${name}_sampler, uv, i32(lod))); }`,
];

const wgslTexSampleHelpers = (tex: UserTextureBinding): readonly string[] => {
  if (tex.isDepthSampled === true) {
    if (tex.kind === "cube") {
      return wgslDepthSamples(tex.name, "vec3<f32>");
    }
    const load = `fn _loadDepth_${tex.name}(texel: vec2<i32>, lod: i32) -> vec4<f32> { return vec4<f32>(textureLoad(${tex.name}, texel, lod)); }`;
    if (tex.needsSampler === false) {
      return [load];
    }
    return [...wgslDepthSamples(tex.name, "vec2<f32>"), load];
  }
  if (tex.name !== "tsl_viewport_texture") {
    return [];
  }
  return [
    `fn _sampleViewport_${tex.name}(uv: vec2<f32>) -> vec4<f32> { return textureSampleLevel(${tex.name}, ${tex.name}_sampler, uv, 0.0); }`,
  ];
};

const wgslDirectReads = (tex: UserTextureBinding): readonly string[] => {
  if (tex.isDepthSampled === true) {
    return [];
  }
  return wgslReadHelpers(tex, tex.needsSampler ?? true);
};

const wgslSingleTexDecls = (tex: UserTextureBinding): readonly string[] => {
  const out = [
    `@group(1) @binding(${String(tex.binding)}) var ${tex.name}: ${wgslTextureDeclType(tex)};`,
  ];
  if (tex.needsSampler ?? tex.kind !== "storage") {
    let sampType = "sampler";
    if (isCompareKind(tex.kind)) {
      sampType = "sampler_comparison";
    }
    out.push(
      `@group(1) @binding(${String(tex.binding + STEP)}) var ${tex.name}_sampler: ${sampType};`,
    );
  }
  out.push(...wgslTexSampleHelpers(tex), ...wgslDirectReads(tex));
  return out;
};

const stageNeedsUniforms = (res: MaterialTslResources, stage: HookStage): boolean =>
  res.userUniforms.length > NO_ITEMS &&
  ((stage === "vertex" && res.vertHasUniforms) || (stage !== "vertex" && res.fragHasUniforms));

const stageTexNameSet = (res: MaterialTslResources, stage: HookStage): ReadonlySet<string> => {
  if (stage === "vertex") {
    return res.vertTexNames;
  }
  return res.fragTexNames;
};

const wgslUniformStructBlock = (uniforms: readonly UserUniformBinding[]): readonly string[] => {
  const out: string[] = ["struct UserUniforms {"];
  for (const entry of uniforms) {
    out.push(wgslUniformFieldLine(entry));
  }
  out.push("}", "@group(1) @binding(0) var<uniform> uUserUniforms: UserUniforms;");
  return out;
};

export const wgslUserBindingHeader = (
  res: MaterialTslResources,
  stage: HookStage,
): readonly string[] => {
  const out: string[] = [];
  if (stageNeedsUniforms(res, stage)) {
    out.push(...wgslUniformStructBlock(res.userUniforms));
  }
  const activeNames = stageTexNameSet(res, stage);
  for (const tex of res.userTextures) {
    if (activeNames.has(tex.name)) {
      out.push(...wgslSingleTexDecls(tex));
    }
  }
  return out;
};

export const wgslUserUniformLocals = (
  res: MaterialTslResources,
  stage: HookStage,
  corpus: string,
): readonly string[] => {
  if (!stageNeedsUniforms(res, stage)) {
    return [];
  }
  const out: string[] = [];
  const first = res.userUniforms[X_OFFSET];
  if (Predicate.isNotUndefined(first)) {
    out.push(`  _ = uUserUniforms._u_${first.name};`);
  }
  for (const entry of res.userUniforms) {
    if (hasShaderIdent(corpus, entry.name)) {
      out.push(...wgslUniformUnpackLines(entry));
    }
  }
  return out;
};

const glslUniformDeclLines = (uniforms: readonly UserUniformBinding[]): readonly string[] => {
  const out: string[] = [];
  for (const entry of uniforms) {
    const glType = TSL_TO_GLSL_TYPE[entry.type] ?? "float";
    if (Predicate.isNotUndefined(entry.length)) {
      out.push(`uniform ${glType} ${entry.name}[${String(entry.length)}];`);
    } else {
      out.push(`uniform ${glType} ${entry.name};`);
    }
  }
  return out;
};

export const glslTopDownHelpers = (
  tex: Readonly<Pick<UserTextureBinding, "name" | "kind">>,
): readonly string[] => {
  if (tex.kind === "cube" || tex.kind === "cube-compare" || tex.kind === "storage") {
    return [];
  }
  const flag = `uTopDown_${tex.name}`;
  return [
    `uniform float ${flag};`,
    `vec2 tslTopDownUv_${tex.name}(vec2 uv) { return vec2(uv.x, ${flag} > 0.5 ? 1.0 - uv.y : uv.y); }`,
    `ivec2 tslTopDownTexel_${tex.name}(ivec2 texel) { return ivec2(texel.x, ${flag} > 0.5 ? textureSize(${tex.name}, 0).y - 1 - texel.y : texel.y); }`,
  ];
};

export const glslUserBindingHeader = (
  res: MaterialTslResources,
  stage: HookStage,
): readonly string[] => {
  const out: string[] = [];
  if (stageNeedsUniforms(res, stage)) {
    out.push(...glslUniformDeclLines(res.userUniforms));
  }
  const activeNames = stageTexNameSet(res, stage);
  for (const tex of res.userTextures) {
    const glslType = GLSL_TEX_TYPE_MAP[tex.kind];
    if (activeNames.has(tex.name) && Predicate.isNotUndefined(glslType)) {
      const declared = Option.getOrElse(glslReadType(tex), () => glslType);
      out.push(
        `uniform ${declared} ${tex.name};`,
        ...glslTopDownHelpers(tex),
        ...glslReadHelpers(tex),
      );
    }
  }
  return out;
};
