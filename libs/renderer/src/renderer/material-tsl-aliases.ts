import { emitGlslExpr, emitWgslExpr, tslOutput } from "@effect-three/tsl/tsl";
import { Array as EffArray, Option, Predicate, String as EffString } from "effect";

import type { MaterialDescriptor, MaterialInput, TslHookInput } from "#/types.ts";

import {
  compileHookInput,
  extractAttachedUpdates,
  extractMrtNormalHook,
  isTslHookValue,
  resolveSetupHookOption,
} from "./material-tsl-hooks.ts";
import type {
  HookStage,
  ObjectUpdateCallback,
  ShaderDialect,
  TslAstParam,
  UserTextureBinding,
  UserUniformBinding,
} from "./material-tsl-hooks.ts";
import { normalizeMaterialInput } from "./targets.ts";
import type { ExtraVertexAttribute } from "./vertex-layout.ts";

export { normalizeMaterialInput } from "./targets.ts";
export { buildMergedExtraAttrs } from "./scene-collect-helpers.ts";
export type { ExtraVertexAttribute, VertexLayoutSchema } from "./vertex-layout.ts";

/** @hime5 effect-three.renderer.material-aliases.wgsl-vert */
const WGSL_VERT_ALIASES: readonly (readonly [string, string])[] = [
  ["tsl_positionGeometry", "  let tsl_positionGeometry = inVert.aPosition;"],
  ["tsl_positionLocal", "  var tsl_positionLocal = inVert.aPosition;"],
  [
    "tsl_positionWorld",
    "  let tsl_positionWorld = (modelMat * vec4<f32>(inVert.aPosition, 1.0)).xyz;",
  ],
  [
    "tsl_positionView",
    "  let tsl_positionView = (uDraw.uViewMatrix * modelMat * vec4<f32>(inVert.aPosition, 1.0)).xyz;",
  ],
  ["tsl_normalGeometry", "  let tsl_normalGeometry = inVert.aNormal;"],
  ["tsl_normalLocal", "  var tsl_normalLocal = inVert.aNormal;"],
  ["tsl_normalWorld", "  let tsl_normalWorld = normalize(vertNormMat * inVert.aNormal);"],
  [
    "tsl_normalView",
    "  let tsl_normalView = normalize((uDraw.uViewMatrix * vec4<f32>(normalize(vertNormMat * inVert.aNormal), 0.0)).xyz);",
  ],
  ["tsl_uv", "  let tsl_uv = inVert.aUv;"],
  ["tsl_cameraPosition", "  let tsl_cameraPosition = uDraw.uCameraPos.xyz;"],
  ["tsl_cameraViewMatrix", "  let tsl_cameraViewMatrix = uDraw.uViewMatrix;"],
  ["tsl_cameraProjectionMatrix", "  let tsl_cameraProjectionMatrix = uDraw.uProjMatrix;"],
  [
    "tsl_modelViewProjection",
    "  let tsl_modelViewProjection = uDraw.uViewProjMatrix * modelMat * vec4<f32>(inVert.aPosition, 1.0);",
  ],
];

/** @hime5 effect-three.renderer.material-aliases.glsl-vert */
const GLSL_VERT_ALIASES: readonly (readonly [string, string])[] = [
  ["tsl_positionGeometry", "  vec3 tsl_positionGeometry = aPosition;"],
  ["tsl_positionLocal", "  vec3 tsl_positionLocal = aPosition;"],
  ["tsl_positionWorld", "  vec3 tsl_positionWorld = (modelMat * vec4(aPosition, 1.0)).xyz;"],
  [
    "tsl_positionView",
    "  vec3 tsl_positionView = (uViewMatrix * modelMat * vec4(aPosition, 1.0)).xyz;",
  ],
  ["tsl_normalGeometry", "  vec3 tsl_normalGeometry = aNormal;"],
  ["tsl_normalLocal", "  vec3 tsl_normalLocal = aNormal;"],
  ["tsl_normalWorld", "  vec3 tsl_normalWorld = normalize(vertNormMat * aNormal);"],
  [
    "tsl_normalView",
    "  vec3 tsl_normalView = normalize((uViewMatrix * vec4(normalize(vertNormMat * aNormal), 0.0)).xyz);",
  ],
  ["tsl_uv", "  vec2 tsl_uv = aUv;"],
  ["tsl_cameraPosition", "  vec3 tsl_cameraPosition = uCameraPos;"],
  ["tsl_cameraViewMatrix", "  mat4 tsl_cameraViewMatrix = uViewMatrix;"],
  ["tsl_cameraProjectionMatrix", "  mat4 tsl_cameraProjectionMatrix = uProjMatrix;"],
  [
    "tsl_modelViewProjection",
    "  vec4 tsl_modelViewProjection = uViewProjMatrix * modelMat * vec4(aPosition, 1.0);",
  ],
];

/** @hime5 effect-three.renderer.material-aliases.wgsl-frag */
const WGSL_FRAG_ALIASES: readonly (readonly [string, string])[] = [
  ["tsl_positionWorld", "  let tsl_positionWorld = vWorldPos;"],
  ["tsl_positionGeometry", "  let tsl_positionGeometry = vLocalPos;"],
  ["tsl_positionLocal", "  let tsl_positionLocal = vLocalPos;"],
  [
    "tsl_positionView",
    "  let tsl_positionView = (uMaterial.uViewMatrix * vec4<f32>(vWorldPos, 1.0)).xyz;",
  ],
  [
    "tsl_positionViewDirection",
    "  let tsl_positionViewDirection = normalize(uMaterial.uCameraAndDepth.xyz - vWorldPos);",
  ],
  ["tsl_normalWorld", "  let tsl_normalWorld = normalize(vNormal);"],
  ["tsl_normalWorldGeometry", "  let tsl_normalWorldGeometry = normalize(vNormal);"],
  [
    "tsl_normalView",
    "  let tsl_normalView = normalize((uMaterial.uViewMatrix * vec4<f32>(normalize(vNormal), 0.0)).xyz);",
  ],
  [
    "tsl_normalViewGeometry",
    "  let tsl_normalViewGeometry = normalize((uMaterial.uViewMatrix * vec4<f32>(normalize(vNormal), 0.0)).xyz);",
  ],
  ["tsl_normalGeometry", "  let tsl_normalGeometry = normalize(vNormal);"],
  ["tsl_normalLocal", "  let tsl_normalLocal = normalize(vNormal);"],
  ["tsl_uv", "  let tsl_uv = vUv;"],
  ["tsl_cameraPosition", "  let tsl_cameraPosition = uMaterial.uCameraAndDepth.xyz;"],
  ["tsl_cameraViewMatrix", "  let tsl_cameraViewMatrix = uMaterial.uViewMatrix;"],
  ["tsl_cameraNear", "  let tsl_cameraNear = uMaterial.uRenderParams.w;"],
  ["tsl_cameraFar", "  let tsl_cameraFar = uMaterial.uCameraAndDepth.w;"],
  [
    "tsl_screenUV",
    "  let tsl_screenUV = fragCoord.xy / max(uMaterial.uResolution.xy, vec2<f32>(1.0, 1.0));",
  ],
  ["tsl_screen_coord", "  let tsl_screen_coord = fragCoord;"],
  ["tsl_screenSize", "  let tsl_screenSize = uMaterial.uResolution.xy;"],
  ["tsl_lightShadowMatrix", "  let tsl_lightShadowMatrix = uMaterial.uLightShadowMatrix;"],
  [
    "tsl_viewportLinearDepth",
    "  let tsl_viewportLinearDepth = length(uMaterial.uCameraAndDepth.xyz - vWorldPos);",
  ],
];

/** @hime5 effect-three.renderer.material-aliases.glsl-frag */
const GLSL_FRAG_ALIASES: readonly (readonly [string, string])[] = [
  ["tsl_positionWorld", "  vec3 tsl_positionWorld = vWorldPos;"],
  ["tsl_positionGeometry", "  vec3 tsl_positionGeometry = vLocalPos;"],
  ["tsl_positionLocal", "  vec3 tsl_positionLocal = vLocalPos;"],
  ["tsl_positionView", "  vec3 tsl_positionView = (uViewMatrix * vec4(vWorldPos, 1.0)).xyz;"],
  [
    "tsl_positionViewDirection",
    "  vec3 tsl_positionViewDirection = normalize(uCameraPos - vWorldPos);",
  ],
  ["tsl_normalWorld", "  vec3 tsl_normalWorld = normalize(vNormal);"],
  ["tsl_normalWorldGeometry", "  vec3 tsl_normalWorldGeometry = normalize(vNormal);"],
  [
    "tsl_normalView",
    "  vec3 tsl_normalView = normalize((uViewMatrix * vec4(normalize(vNormal), 0.0)).xyz);",
  ],
  [
    "tsl_normalViewGeometry",
    "  vec3 tsl_normalViewGeometry = normalize((uViewMatrix * vec4(normalize(vNormal), 0.0)).xyz);",
  ],
  ["tsl_normalGeometry", "  vec3 tsl_normalGeometry = normalize(vNormal);"],
  ["tsl_normalLocal", "  vec3 tsl_normalLocal = normalize(vNormal);"],
  ["tsl_uv", "  vec2 tsl_uv = vUv;"],
  ["tsl_cameraPosition", "  vec3 tsl_cameraPosition = uCameraPos;"],
  ["tsl_cameraViewMatrix", "  mat4 tsl_cameraViewMatrix = uViewMatrix;"],
  ["tsl_cameraNear", "  float tsl_cameraNear = uNearPlane;"],
  ["tsl_cameraFar", "  float tsl_cameraFar = uFarPlane;"],
  ["tsl_screenUV", "  vec2 tsl_screenUV = gl_FragCoord.xy / max(uResolution, vec2(1.0, 1.0));"],
  ["tsl_screenSize", "  vec2 tsl_screenSize = uResolution;"],
  ["tsl_lightShadowMatrix", "  mat4 tsl_lightShadowMatrix = uLightShadowMatrix;"],
  ["tsl_viewportLinearDepth", "  float tsl_viewportLinearDepth = length(uCameraPos - vWorldPos);"],
];

const selectAliasTable = (
  dialect: ShaderDialect,
  stage: HookStage,
): readonly (readonly [string, string])[] => {
  if (dialect === "wgsl" && stage === "vertex") {
    return WGSL_VERT_ALIASES;
  }
  if (dialect === "glsl" && stage === "vertex") {
    return GLSL_VERT_ALIASES;
  }
  if (dialect === "wgsl") {
    return WGSL_FRAG_ALIASES;
  }
  return GLSL_FRAG_ALIASES;
};

export const emitReferencedAliases = (
  codeCorpus: string,
  dialect: ShaderDialect,
  stage: HookStage,
): readonly string[] => {
  const table = selectAliasTable(dialect, stage);
  const out: string[] = [];
  for (const [token, decl] of table) {
    if (EffString.includes(token)(codeCorpus)) {
      out.push(decl);
    }
  }
  return out;
};

const hashMrtHook = (hookOpt: Option.Option<TslHookInput>): string => {
  const mrtNorm = extractMrtNormalHook(hookOpt, "wgsl");
  if (Option.isSome(mrtNorm)) {
    return `mrt:${EffArray.join(mrtNorm.value.statements, ";")}:${mrtNorm.value.code}`;
  }
  return "mrt";
};

const hookKeyFragment = (hookOpt: Option.Option<TslHookInput>): string => {
  if (Option.isNone(hookOpt)) {
    return "";
  }
  const raw: unknown = hookOpt.value;
  if (!isTslHookValue(raw)) {
    return hashMrtHook(hookOpt);
  }
  const compiled = compileHookInput(hookOpt, "wgsl");
  if (Option.isNone(compiled)) {
    return "";
  }
  return `${EffArray.join(compiled.value.statements, ";")}:${compiled.value.code}`;
};

const hashSetupClosure = (
  setupOpt: MaterialDescriptor["hooks"]["setupPosition"],
  stage: HookStage,
): string => {
  if (Option.isNone(setupOpt)) {
    return "";
  }
  const gpuOut = hookKeyFragment(resolveSetupHookOption(setupOpt, "webgpu", stage));
  const glOut = hookKeyFragment(resolveSetupHookOption(setupOpt, "webgl2", stage));
  return `${gpuOut}~${glOut}`;
};

const hashSetupFogClosure = (setupFogOpt: MaterialDescriptor["hooks"]["setupFog"]): string => {
  if (Option.isNone(setupFogOpt)) {
    return "";
  }
  const sentinel = tslOutput();
  const gpuFog = hookKeyFragment(
    Option.some(setupFogOpt.value({ coordinateSystem: "webgpu", stage: "fragment" }, sentinel)),
  );
  const glFog = hookKeyFragment(
    Option.some(setupFogOpt.value({ coordinateSystem: "webgl2", stage: "fragment" }, sentinel)),
  );
  return `${gpuFog}~${glFog}`;
};

const allHookSlots = (material: MaterialDescriptor): readonly Option.Option<TslHookInput>[] => [
  material.hooks.positionNode,
  material.hooks.vertexNode,
  material.hooks.fragmentNode,
  material.hooks.colorNode,
  material.hooks.opacityNode,
  material.hooks.normalNode,
  material.hooks.roughnessNode,
  material.hooks.metalnessNode,
  material.hooks.emissiveNode,
  material.hooks.aoNode,
  material.hooks.clearcoatNode,
  material.hooks.clearcoatRoughnessNode,
  material.hooks.outputNode,
  material.hooks.mrtNode,
  material.hooks.maskNode,
  material.hooks.maskShadowNode,
  material.hooks.castShadowPositionNode,
  material.hooks.castShadowNode,
  material.hooks.backdropNode,
  material.hooks.backdropAlphaNode,
];

export const computeMaterialHooksKey = (materialInput: MaterialInput): string => {
  const mat = normalizeMaterialInput(materialInput);
  const parts: string[] = [];
  for (const slot of allHookSlots(mat)) {
    parts.push(hookKeyFragment(slot));
  }
  parts.push(
    hashSetupClosure(mat.hooks.setupPosition, "vertex"),
    hashSetupClosure(mat.hooks.setupPositionView, "vertex"),
    hashSetupFogClosure(mat.hooks.setupFog),
  );
  return EffArray.join(parts, "|");
};

export const collectMaterialObjectUpdates = (
  material: MaterialDescriptor,
): readonly ObjectUpdateCallback[] => {
  const out: ObjectUpdateCallback[] = [];
  for (const slot of allHookSlots(material)) {
    if (Option.isSome(slot)) {
      out.push(...extractAttachedUpdates(slot.value));
    }
  }
  if (Option.isSome(material.hooks.onBeforeDraw)) {
    const before = material.hooks.onBeforeDraw.value;
    out.push((ev) => {
      before({ frameId: ev.frameId, object: ev.object });
    });
  }
  return out;
};

/** @hime5 effect-three.renderer.material-aliases.custom-varying */
export interface CustomVaryingSpec {
  readonly name: string;
  readonly location: number;
  readonly wgslType: string;
  readonly glslType: string;
  readonly isInteger: boolean;
  readonly sourceKind: "attribute" | "varying";
  readonly wgslSourceExpr: string;
  readonly glslSourceExpr: string;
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

export const wgslExtraVertInputs = (
  extras: readonly ExtraVertexAttribute[],
  hasInstanceMatrix: boolean,
): readonly string[] => {
  const out: string[] = [];
  for (const attr of extras) {
    out.push(`  @location(${String(attr.location)}) ${attr.name}: ${attr.wgslType},`);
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
    if (EffString.includes(attr.name)(corpus)) {
      out.push(`  let ${attr.name} = inVert.${attr.name};`);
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
    let interp = "";
    if (item.isInteger) {
      interp = "@interpolate(flat) ";
    }
    out.push(`  ${interp}@location(${String(item.location)}) ${item.name}: ${item.wgslType},`);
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
      wgslSourceExpr: `inVert.${spec.name}`,
      glslSourceExpr: spec.name,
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
  };
};

export const resolveExplicitVaryingSpec = (
  name: string,
  info: Readonly<{ type: string; source: Option.Option<TslAstParam> }>,
  loc: number,
): CustomVaryingSpec => {
  const wgslType = TSL_TO_WGSL_TYPE[info.type] ?? "vec3<f32>";
  const glslType = TSL_TO_GLSL_TYPE[info.type] ?? "vec3";
  let wgslSrc = `${wgslType}(0)`;
  let glslSrc = `${glslType}(0)`;
  if (Option.isSome(info.source)) {
    wgslSrc = emitWgslExpr(info.source.value);
    glslSrc = emitGlslExpr(info.source.value);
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
  };
};
