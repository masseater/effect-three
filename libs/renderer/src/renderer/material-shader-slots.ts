import { ONE, ZERO } from "@effect-three/core/numbers";
import { Array as EffArray, Option, Predicate, String as EffString } from "effect";

import type {
  CoordinateSystemKind,
  MaterialDescriptor,
  ToneMappingKind,
  TslHookInput,
} from "#/types.ts";

import { TSL_TO_GLSL_TYPE, TSL_TO_WGSL_TYPE, hasShaderIdent } from "./material-tsl-aliases.ts";
import type { MaterialTslResources } from "./material-tsl-aliases.ts";
import {
  compileHookInput,
  resolveFogHookOption,
  resolveSetupHookOption,
} from "./material-tsl-hooks.ts";
import type {
  HookStage,
  ShaderDialect,
  UserTextureBinding,
  UserUniformBinding,
} from "./material-tsl-hooks.ts";
import type { CustomLightNodeSpec } from "./material-tsl-light-bindings.ts";
import { shadingEmitter } from "./shading-dialect.ts";

export { declareLocalsOnce, finishWgslBody } from "./material-tsl-stmts.ts";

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
  readonly maxLights: number;
  readonly hasMrtNormal: boolean;
  readonly sceneFogNode?: TslHookInput;
  readonly lightShadowNodes?: readonly CustomLightNodeSpec[];
  readonly customLightNodes?: readonly CustomLightNodeSpec[];
  readonly coord: CoordinateSystemKind;
  readonly resources: MaterialTslResources;
}

export const emitVertexSlotLines = (
  material: MaterialDescriptor,
  dialect: ShaderDialect,
  coord: CoordinateSystemKind,
): readonly string[] => {
  const lines: string[] = [];
  const setupPos = compileHookInput(
    resolveSetupHookOption(material.hooks.setupPosition, coord, "vertex"),
    dialect,
  );
  if (Option.isSome(setupPos)) {
    lines.push(...setupPos.value.statements);
    if (setupPos.value.code !== "" && setupPos.value.code !== "0.0") {
      lines.push(`  localPos = ${setupPos.value.code};`);
    }
  }
  const posNode = compileHookInput(material.hooks.positionNode, dialect);
  if (Option.isSome(posNode)) {
    lines.push(...posNode.value.statements, `  localPos = ${posNode.value.code};`);
  }
  return lines;
};

export const emitSetupPosViewLines = (
  material: MaterialDescriptor,
  dialect: ShaderDialect,
  coord: CoordinateSystemKind,
): readonly string[] => {
  const setupView = compileHookInput(
    resolveSetupHookOption(material.hooks.setupPositionView, coord, "vertex"),
    dialect,
  );
  if (Option.isNone(setupView)) {
    return [];
  }
  if (dialect === "wgsl") {
    return [
      ...setupView.value.statements,
      `  let _viewPos = ${setupView.value.code};`,
      "  outVert.position = uDraw.uProjMatrix * vec4<f32>(_viewPos, 1.0);",
    ];
  }
  return [
    ...setupView.value.statements,
    `  vec3 _viewPos = ${setupView.value.code};`,
    "  gl_Position = uProjMatrix * vec4(_viewPos, 1.0);",
  ];
};

export const syncMutatedVertLocals = (lines: readonly string[]): readonly string[] => {
  const joined = EffArray.join(lines, "\n");
  const out: string[] = [];
  if (EffString.includes("tsl_positionLocal =")(joined)) {
    out.push("  localPos = tsl_positionLocal;");
  }
  if (EffString.includes("tsl_normalLocal =")(joined)) {
    out.push("  localNorm = tsl_normalLocal;");
  }
  return out;
};

export const emitNormalOverride = (
  material: MaterialDescriptor,
  dialect: ShaderDialect,
): readonly string[] => {
  const compiled = compileHookInput(material.hooks.normalNode, dialect);
  if (Option.isNone(compiled)) {
    return [];
  }
  const emit = shadingEmitter(dialect);
  return [
    ...compiled.value.statements,
    `  norm = normalize((${emit.vec4}(${compiled.value.code}, 0.0) * ${emit.inputs.viewMatrix}).xyz);`,
  ];
};

export const emitSurfaceOverrides = (
  material: MaterialDescriptor,
  dialect: ShaderDialect,
): readonly string[] => {
  const lines: string[] = [];
  const { hooks } = material;
  const pairs: readonly (readonly [Option.Option<TslHookInput>, string, string])[] = [
    [hooks.roughnessNode, "rough = ", ";"],
    [hooks.metalnessNode, "metal = ", ";"],
    [hooks.clearcoatNode, "coatVal = ", ";"],
    [hooks.clearcoatRoughnessNode, "coatRough = ", ";"],
    [hooks.aoNode, "aoFactor = ", ";"],
    [hooks.emissiveNode, "emissiveCol = ", ";"],
  ];
  for (const [slot, prefix, suffix] of pairs) {
    const compiled = compileHookInput(slot, dialect);
    if (Option.isSome(compiled)) {
      lines.push(...compiled.value.statements, `  ${prefix}${compiled.value.code}${suffix}`);
    }
  }
  return lines;
};

const appendCompiledHook = (
  slot: Option.Option<TslHookInput>,
  dialect: ShaderDialect,
  wrap: (code: string) => string,
): readonly string[] => {
  const compiled = compileHookInput(slot, dialect);
  if (Option.isNone(compiled)) {
    return [];
  }
  return [...compiled.value.statements, wrap(compiled.value.code)];
};

/** @hime5 effect-three.renderer.material-shader-slots.opacity-uniform */
const OPACITY_UNIFORM: Readonly<Record<ShaderDialect, string>> = {
  glsl: "uOpacity",
  wgsl: "uMaterial.uBaseColor.w",
};

const emitColorOverride = (
  material: MaterialDescriptor,
  dialect: ShaderDialect,
): readonly string[] => {
  const compiled = compileHookInput(material.hooks.colorNode, dialect);
  if (Option.isNone(compiled)) {
    return [];
  }
  const { statements, code, isVec4 } = compiled.value;
  if (!isVec4) {
    return [...statements, `  baseColor = ${code};`, `  outAlpha = ${OPACITY_UNIFORM[dialect]};`];
  }
  return [
    ...statements,
    shadingEmitter(dialect).constant("vec4", "nodeColor", code),
    "  baseColor = nodeColor.rgb;",
    `  outAlpha = nodeColor.a * ${OPACITY_UNIFORM[dialect]};`,
  ];
};

const surfaceAlpha = (material: MaterialDescriptor, dialect: ShaderDialect): string => {
  const color = compileHookInput(material.hooks.colorNode, dialect);
  if (Option.isNone(color)) {
    return "texAlpha";
  }
  if (color.value.isVec4) {
    return "nodeColor.a";
  }
  return "1.0";
};

export const emitBaseAndMaskOverrides = (
  material: MaterialDescriptor,
  dialect: ShaderDialect,
): readonly string[] => [
  ...appendCompiledHook(
    material.hooks.maskNode,
    dialect,
    (code) => `  if (!(${code})) { discard; }`,
  ),
  ...emitColorOverride(material, dialect),
  ...appendCompiledHook(
    material.hooks.opacityNode,
    dialect,
    (code) => `  outAlpha = ${surfaceAlpha(material, dialect)} * (${code});`,
  ),
];

const emitBackdropLines = (
  material: MaterialDescriptor,
  dialect: ShaderDialect,
): readonly string[] => {
  const backdrop = compileHookInput(material.hooks.backdropNode, dialect);
  if (Option.isNone(backdrop)) {
    return [];
  }
  const alphaOpt = compileHookInput(material.hooks.backdropAlphaNode, dialect);
  const alphaStmts = alphaOpt.pipe(
    Option.map((item) => item.statements),
    Option.getOrElse((): readonly string[] => []),
  );
  const alphaCode = alphaOpt.pipe(
    Option.map((item) => item.code),
    Option.getOrElse(() => "1.0"),
  );
  return [
    ...alphaStmts,
    ...backdrop.value.statements,
    `  litColor = mix(litColor, ${backdrop.value.code}, ${alphaCode});`,
  ];
};

const emitOutputNodeLines = (
  material: MaterialDescriptor,
  dialect: ShaderDialect,
): readonly string[] => {
  const outHook = compileHookInput(material.hooks.outputNode, dialect);
  if (Option.isNone(outHook)) {
    return [];
  }
  if (!outHook.value.isVec4) {
    return [...outHook.value.statements, `  litColor = ${outHook.value.code};`];
  }
  if (dialect === "wgsl") {
    return [
      ...outHook.value.statements,
      `  let outOverride = ${outHook.value.code};`,
      "  litColor = outOverride.xyz;",
      "  outAlpha = outOverride.w;",
    ];
  }
  return [
    ...outHook.value.statements,
    `  vec4 outOverride = ${outHook.value.code};`,
    "  litColor = outOverride.rgb;",
    "  outAlpha = outOverride.a;",
  ];
};

const emitFogHookLines = (ctx: FragCompileContext, dialect: ShaderDialect): readonly string[] => {
  const fogOpt = compileHookInput(
    resolveFogHookOption(ctx.material, ctx.sceneFogNode, ctx.coord),
    dialect,
  );
  if (Option.isNone(fogOpt)) {
    return [];
  }
  if (dialect === "wgsl") {
    return [
      "  let tsl_output = vec4<f32>(litColor, outAlpha);",
      ...fogOpt.value.statements,
      `  let fogVal = ${fogOpt.value.code};`,
      "  litColor = fogVal.xyz;",
    ];
  }
  return [
    "  vec4 tsl_output = vec4(litColor, outAlpha);",
    ...fogOpt.value.statements,
    `  vec4 fogVal = ${fogOpt.value.code};`,
    "  litColor = fogVal.rgb;",
  ];
};

export const emitPostLightHookLines = (
  ctx: FragCompileContext,
  dialect: ShaderDialect,
): readonly string[] => [
  ...emitBackdropLines(ctx.material, dialect),
  ...emitOutputNodeLines(ctx.material, dialect),
  ...emitFogHookLines(ctx, dialect),
];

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
  const len = String(entry.length ?? ONE);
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
    cube: "texture_cube<f32>",
    "cube-compare": "texture_depth_cube",
    "depth-compare": "texture_depth_2d",
  };

const wgslTextureDeclType = (tex: UserTextureBinding): string => {
  if (tex.kind === "storage") {
    return `texture_storage_2d<${tex.storageFormat ?? "rgba16float"}, write>`;
  }
  if (tex.isDepthSampled === true) {
    return WGSL_TEXTURE_TYPES["depth-compare"];
  }
  return WGSL_TEXTURE_TYPES[tex.kind];
};

const wgslTexSampleHelpers = (tex: UserTextureBinding): readonly string[] => {
  if (tex.isDepthSampled === true) {
    const load = `fn _loadDepth_${tex.name}(texel: vec2<i32>, lod: i32) -> vec4<f32> { return vec4<f32>(textureLoad(${tex.name}, texel, lod), 0.0, 0.0, 1.0); }`;
    if (tex.needsSampler === false) {
      return [load];
    }
    return [
      `fn _sampleDepth_${tex.name}(uv: vec2<f32>) -> vec4<f32> { return vec4<f32>(textureSampleLevel(${tex.name}, ${tex.name}_sampler, uv, 0), 0.0, 0.0, 1.0); }`,
      `fn _sampleDepthLod_${tex.name}(uv: vec2<f32>, lod: f32) -> vec4<f32> { return vec4<f32>(textureSampleLevel(${tex.name}, ${tex.name}_sampler, uv, i32(lod)), 0.0, 0.0, 1.0); }`,
      load,
    ];
  }
  if (tex.name !== "tsl_viewport_texture") {
    return [];
  }
  return [
    `fn _sampleViewport_${tex.name}(uv: vec2<f32>) -> vec4<f32> { return textureSampleLevel(${tex.name}, ${tex.name}_sampler, uv, 0.0); }`,
  ];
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
      `@group(1) @binding(${String(tex.binding + ONE)}) var ${tex.name}_sampler: ${sampType};`,
    );
  }
  out.push(...wgslTexSampleHelpers(tex));
  return out;
};

const stageNeedsUniforms = (res: MaterialTslResources, stage: HookStage): boolean =>
  res.userUniforms.length > ZERO &&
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
  const first = res.userUniforms[ZERO];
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

const glslTopDownHelpers = (tex: UserTextureBinding): readonly string[] => {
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
      out.push(`uniform ${glslType} ${tex.name};`, ...glslTopDownHelpers(tex));
    }
  }
  return out;
};
