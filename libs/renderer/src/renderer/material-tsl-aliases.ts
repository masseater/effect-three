import { emitGlslMaterialExpr, emitWgslExpr } from "@effect-three/tsl/tsl";
import { Array as EffArray, Option, Predicate, pipe } from "effect";

import type {
  CoordinateSystemKind,
  MaterialDescriptor,
  MaterialInput,
  TslHookInput,
} from "#/types.ts";

import { lightingModelNodes } from "./custom-lighting.ts";
import {
  compileHookInput,
  extractAttachedUpdates,
  extractMrtNormalHook,
  extractMrtNormalHookInput,
  isTslHookValue,
  resolveFogHookOption,
  resolveSetupHookOption,
} from "./material-tsl-hooks.ts";
import type {
  HookStage,
  ObjectUpdateCallback,
  TslAstParam,
  UserTextureBinding,
  UserUniformBinding,
  VaryingSourceKind,
} from "./material-tsl-hooks.ts";
import { hasShaderIdent } from "./material-tsl-light-bindings.ts";
import type { CustomLightNodeSpec } from "./material-tsl-light-bindings.ts";
import { displacementNode, layerHookSlots, surfaceMapNodes } from "./surface-maps.ts";
import { normalizeMaterialInput } from "./targets.ts";
import type { ExtraVertexAttribute } from "./vertex-layout.ts";

export { normalizeMaterialInput } from "./targets.ts";
export { buildMergedExtraAttrs } from "./scene-collect-helpers.ts";
export { viewportKindOf } from "./viewport-textures.ts";
export { hasShaderIdent } from "./material-tsl-light-bindings.ts";
export type { ExtraVertexAttribute, VertexLayoutSchema } from "./vertex-layout.ts";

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

const hashFog = (material: MaterialDescriptor, sceneFogNode?: TslHookInput): string => {
  const gpuOut = hookKeyFragment(resolveFogHookOption(material, sceneFogNode, "webgpu"));
  const glOut = hookKeyFragment(resolveFogHookOption(material, sceneFogNode, "webgl2"));
  return `${gpuOut}~${glOut}`;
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
  extractMrtNormalHookInput(material.hooks.mrtNode),
  material.hooks.maskNode,
  material.hooks.maskShadowNode,
  material.hooks.castShadowPositionNode,
  material.hooks.castShadowNode,
  material.hooks.backdropNode,
  material.hooks.backdropAlphaNode,
  ...lightingModelNodes(material),
  ...layerHookSlots(material),
  displacementNode(material),
  ...surfaceMapNodes(material),
];

export const computeMaterialHooksKey = (
  materialInput: MaterialInput,
  sceneFogNode?: TslHookInput,
): string => {
  const mat = normalizeMaterialInput(materialInput);
  const parts: string[] = [];
  for (const slot of allHookSlots(mat)) {
    parts.push(hookKeyFragment(slot));
  }
  parts.push(
    hashSetupClosure(mat.hooks.setupPosition, "vertex"),
    hashSetupClosure(mat.hooks.setupPositionView, "vertex"),
    hashFog(mat, sceneFogNode),
  );
  return EffArray.join(parts, "|");
};

/** @hime5 effect-three.renderer.material-aliases.update-spec */
export interface MaterialUpdateCollectSpec {
  readonly coordinateSystem?: CoordinateSystemKind;
  readonly sceneFogNode?: TslHookInput;
  readonly lightShadowNodes?: readonly CustomLightNodeSpec[];
  readonly customLightNodes?: readonly CustomLightNodeSpec[];
}

const collectSpecHookSlots = (
  material: MaterialDescriptor,
  spec: MaterialUpdateCollectSpec = {},
): readonly Option.Option<TslHookInput>[] => {
  const {
    coordinateSystem = "webgpu",
    sceneFogNode,
    lightShadowNodes = [],
    customLightNodes = [],
  } = spec;
  const slots: Option.Option<TslHookInput>[] = [
    ...allHookSlots(material),
    resolveSetupHookOption(material.hooks.setupPosition, coordinateSystem, "vertex"),
    resolveSetupHookOption(material.hooks.setupPositionView, coordinateSystem, "vertex"),
    resolveFogHookOption(material, sceneFogNode, coordinateSystem),
  ];
  for (const entry of [...lightShadowNodes, ...customLightNodes]) {
    slots.push(Option.some(entry.node));
  }
  return slots;
};

export const collectMaterialObjectUpdates = (
  material: MaterialDescriptor,
  spec?: MaterialUpdateCollectSpec,
): readonly ObjectUpdateCallback[] => {
  const seen = new Set<ObjectUpdateCallback>();
  for (const slot of collectSpecHookSlots(material, spec)) {
    if (Option.isSome(slot)) {
      for (const cb of extractAttachedUpdates(slot.value)) {
        seen.add(cb);
      }
    }
  }
  const out = [...seen];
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
  readonly sourceKind: VaryingSourceKind;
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

const boundAttrs = (extras: readonly ExtraVertexAttribute[]): readonly ExtraVertexAttribute[] =>
  pipe(
    extras,
    EffArray.filter(({ fallback }) => Predicate.isUndefined(fallback)),
  );

const attrSource = ({ name, wgslType, fallback }: ExtraVertexAttribute): string => {
  if (Predicate.isUndefined(fallback)) {
    return `inVert.${name}`;
  }
  return `${wgslType}(${String(fallback)})`;
};

export const wgslExtraVertInputs = (
  extras: readonly ExtraVertexAttribute[],
  hasInstanceMatrix: boolean,
): readonly string[] => {
  const out: string[] = [];
  for (const attr of boundAttrs(extras)) {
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
      wgslSourceExpr: attrSource(matched),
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
  };
};
