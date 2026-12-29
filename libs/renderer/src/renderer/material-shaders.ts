import { FOUR, ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { lookupTslResource } from "@effect-three/tsl/tsl";
import { Number as EffNumber, Option, Predicate } from "effect";

import type {
  CoordinateSystemKind,
  MaterialDescriptor,
  MaterialInput,
  ToneMappingKind,
  TslHookInput,
} from "#/types.ts";

import { buildMaterialFragmentGlsl, buildMaterialVertexGlsl } from "./material-glsl-builder.ts";
import {
  checkTextureValueIsDepth,
  childAstNodes,
  compileShadowShadersForPlan,
  resolveTexOpKind,
} from "./material-shadow-shaders.ts";
import {
  buildMergedExtraAttrs,
  collectMaterialObjectUpdates,
  normalizeMaterialInput,
  resolveAttrVaryingSpec,
  resolveExplicitVaryingSpec,
} from "./material-tsl-aliases.ts";
import type {
  CustomVaryingSpec,
  ExtraVertexAttribute,
  MaterialTslResources,
  VertexLayoutSchema,
} from "./material-tsl-aliases.ts";
import {
  extractAttachedStatements,
  extractHookAstNode,
  extractMrtNormalHookInput,
  isAstNode,
  resolveFogHookOption,
  resolveSetupHookOption,
} from "./material-tsl-hooks.ts";
import type {
  HookStage,
  TslAstParam,
  TslStatementLike,
  UserTextureBinding,
  UserTextureKind,
  UserUniformBinding,
} from "./material-tsl-hooks.ts";
import { buildMaterialFragmentWgsl, buildMaterialVertexWgsl } from "./material-wgsl-builder.ts";
import { MAX_SCENE_LIGHTS } from "./scene-utils.ts";

/** @hime5 effect-three.renderer.material-shaders.max-lights */
export const MAX_MATERIAL_LIGHTS = MAX_SCENE_LIGHTS;

/** @hime5 effect-three.renderer.material-shaders.first-custom-varying-loc */
const FIRST_CUSTOM_VARYING_LOCATION = 4;

/** @hime5 effect-three.renderer.material-shaders.std-attr-names */
const BUILTIN_ATTR_NAMES: ReadonlySet<string> = new Set([
  "position",
  "normal",
  "uv",
  "aPosition",
  "aNormal",
  "aUv",
]);

/** @hime5 effect-three.renderer.material-shaders.tex-kind-rank */
const TEX_KIND_RANK: Readonly<Record<UserTextureKind, number>> = {
  "2d": ZERO,
  cube: ONE,
  "2d-array": TWO,
  "depth-compare": THREE,
  storage: FOUR,
};

/** @hime5 effect-three.renderer.material-shaders.spec */
export interface MaterialShaderSpec {
  readonly material: MaterialInput;
  readonly toneMapping?: ToneMappingKind;
  readonly maxLights?: number;
  readonly vertexLayout?: VertexLayoutSchema;
  readonly mrtAttachmentCount?: number;
  readonly sceneFogNode?: TslHookInput;
  readonly coordinateSystem?: CoordinateSystemKind;
  readonly hasInstanceMatrix?: boolean;
  readonly hasShadowMap?: boolean;
  readonly fullscreenQuad?: boolean;
  readonly customShadowNode?: TslHookInput;
}

/** @hime5 effect-three.renderer.material-shaders.compiled */
export interface CompiledMaterialShaders {
  readonly vertexWgsl: string;
  readonly fragmentWgsl: string;
  readonly vertexGlsl: string;
  readonly fragmentGlsl: string;
  readonly shadowVertexWgsl: string;
  readonly shadowFragmentWgsl: string;
  readonly shadowVertexGlsl: string;
  readonly shadowFragmentGlsl: string;
  readonly userUniforms: readonly UserUniformBinding[];
  readonly userTextures: readonly UserTextureBinding[];
  readonly onObjectUpdates: ReturnType<typeof collectMaterialObjectUpdates>;
  readonly hasMrtNormal: boolean;
}

/** @hime5 effect-three.renderer.material-shaders.tex-accum */
interface TexAccumEntry {
  readonly name: string;
  kind: UserTextureKind;
  needsSampler: boolean;
  isDepthSampled: boolean;
  storageFormat: string;
  getTexture: () => unknown;
}

const emptyTexGetter = (): unknown => Option.getOrUndefined(Option.none());

const resolveUniformBinding = (
  ast: Extract<TslAstParam, { readonly op: "uniform" }>,
): UserUniformBinding => {
  const metaOpt = lookupTslResource(ast);
  if (Option.isSome(metaOpt) && metaOpt.value.kind === "uniform-array") {
    return {
      name: ast.name,
      type: metaOpt.value.type,
      length: Math.max(ONE, metaOpt.value.readLength()),
      readValue: metaOpt.value.readValue,
    };
  }
  if (Option.isSome(metaOpt) && metaOpt.value.kind === "uniform") {
    return { name: ast.name, type: metaOpt.value.type, readValue: metaOpt.value.readValue };
  }
  return { name: ast.name, type: ast.type, readValue: emptyTexGetter };
};

const indexAttrsByName = (
  extraAttrs: readonly ExtraVertexAttribute[],
): ReadonlyMap<string, ExtraVertexAttribute> => {
  const out = new Map<string, ExtraVertexAttribute>();
  for (const attr of extraAttrs) {
    out.set(attr.name, attr);
  }
  return out;
};

class TslMaterialAnalyzer {
  readonly #uniforms = new Map<string, UserUniformBinding>();
  readonly #textures = new Map<string, TexAccumEntry>();
  readonly #vertTexNames = new Set<string>();
  readonly #fragTexNames = new Set<string>();
  readonly #attrTypes = new Map<string, string>();
  readonly #fragAttrs = new Map<string, string>();
  readonly #varyings = new Map<
    string,
    Readonly<{ type: string; source: Option.Option<TslAstParam> }>
  >();
  #vertHasUniforms = false;
  #fragHasUniforms = false;

  #recordTexture(
    spec: Readonly<{
      astOrName: object | string;
      name: string;
      kind: UserTextureKind;
      needsSampler: boolean;
      stage: HookStage;
    }>,
  ): void {
    const metaOpt = lookupTslResource(spec.astOrName);
    let getter = emptyTexGetter;
    let storageFormat = "rgba16float";
    if (Option.isSome(metaOpt) && "getTexture" in metaOpt.value) {
      getter = metaOpt.value.getTexture;
      if (metaOpt.value.kind === "storage") {
        storageFormat = metaOpt.value.format;
      }
    }
    this.#mergeTextureEntry(spec, {
      getter,
      storageFormat,
      depthSampled: spec.kind === "2d" && checkTextureValueIsDepth(getter()),
    });
  }

  #mergeTextureEntry(
    spec: Readonly<{
      name: string;
      kind: UserTextureKind;
      needsSampler: boolean;
      stage: HookStage;
    }>,
    info: Readonly<{ getter: () => unknown; storageFormat: string; depthSampled: boolean }>,
  ): void {
    const existing = this.#textures.get(spec.name);
    if (Predicate.isUndefined(existing)) {
      this.#textures.set(spec.name, {
        name: spec.name,
        kind: spec.kind,
        needsSampler: spec.needsSampler,
        isDepthSampled: info.depthSampled,
        storageFormat: info.storageFormat,
        getTexture: info.getter,
      });
    } else {
      if (TEX_KIND_RANK[spec.kind] > TEX_KIND_RANK[existing.kind]) {
        existing.kind = spec.kind;
      }
      existing.needsSampler ||= spec.needsSampler;
      existing.isDepthSampled ||= info.depthSampled;
    }
    if (spec.stage === "vertex") {
      this.#vertTexNames.add(spec.name);
    } else {
      this.#fragTexNames.add(spec.name);
    }
  }

  #recordUniform(ast: Extract<TslAstParam, { readonly op: "uniform" }>, stage: HookStage): void {
    if (stage === "vertex") {
      this.#vertHasUniforms = true;
    } else {
      this.#fragHasUniforms = true;
    }
    this.#uniforms.getOrInsertComputed(ast.name, () => resolveUniformBinding(ast));
  }

  #recordAttribute(name: string, type: string, stage: HookStage): void {
    if (BUILTIN_ATTR_NAMES.has(name)) {
      return;
    }
    this.#attrTypes.set(name, type);
    if (stage === "fragment") {
      this.#fragAttrs.set(name, type);
    }
  }

  #recordVarying(ast: Extract<TslAstParam, { readonly op: "varying" }>): void {
    if (this.#varyings.has(ast.name)) {
      return;
    }
    const metaOpt = lookupTslResource(ast);
    if (Option.isSome(metaOpt) && metaOpt.value.kind === "varying") {
      this.#varyings.set(ast.name, {
        type: metaOpt.value.type,
        source: Option.some(metaOpt.value.source),
      });
      this.#walkAst(metaOpt.value.source, "vertex");
      return;
    }
    this.#varyings.set(ast.name, { type: ast.type, source: Option.none() });
  }

  #visitAstLeaf(ast: TslAstParam, stage: HookStage): void {
    if (ast.op === "uniform") {
      this.#recordUniform(ast, stage);
    } else if (ast.op === "attribute") {
      this.#recordAttribute(ast.name, ast.type, stage);
    } else if (ast.op === "varying") {
      this.#recordVarying(ast);
    } else {
      const texOpt = resolveTexOpKind(ast);
      if (Option.isSome(texOpt)) {
        this.#recordTexture({ astOrName: ast, ...texOpt.value, stage });
      }
    }
  }

  #walkAst(ast: TslAstParam, stage: HookStage): void {
    this.#visitAstLeaf(ast, stage);
    for (const child of childAstNodes(ast)) {
      this.#walkAst(child, stage);
    }
  }

  #walkStatements(stmts: readonly TslStatementLike[], stage: HookStage): void {
    for (const stmt of stmts) {
      if (stmt.kind === "texture-store" && Predicate.isNotUndefined(stmt.name)) {
        this.#recordTexture({
          astOrName: stmt.name,
          name: stmt.name,
          kind: "storage",
          needsSampler: false,
          stage,
        });
      }
      for (const expr of [stmt.value, stmt.coord, stmt.cond, stmt.start, stmt.end]) {
        if (isAstNode(expr)) {
          this.#walkAst(expr, stage);
        }
      }
      for (const block of [stmt.thenBody, stmt.elseBody, stmt.body]) {
        if (Predicate.isNotUndefined(block)) {
          this.#walkStatements(block, stage);
        }
      }
    }
  }

  public walkHook(hookOpt: Option.Option<TslHookInput>, stage: HookStage): void {
    if (Option.isNone(hookOpt)) {
      return;
    }
    this.#walkStatements(extractAttachedStatements(hookOpt.value), stage);
    const astOpt = extractHookAstNode(hookOpt.value);
    if (Option.isSome(astOpt)) {
      this.#walkAst(astOpt.value, stage);
    }
  }

  #finalizeTextures(hasUniforms: boolean): readonly UserTextureBinding[] {
    const out: UserTextureBinding[] = [];
    let binding = Number(hasUniforms);
    for (const item of this.#textures.values()) {
      const needsSampler = item.kind !== "storage" && item.needsSampler;
      out.push({
        name: item.name,
        kind: item.kind,
        binding,
        getTexture: item.getTexture,
        needsSampler,
        isDepthSampled: item.isDepthSampled,
        storageFormat: item.storageFormat,
      });
      binding += ONE + Number(needsSampler);
    }
    return out;
  }

  #buildVaryings(extraAttrs: readonly ExtraVertexAttribute[]): readonly CustomVaryingSpec[] {
    const out: CustomVaryingSpec[] = [];
    const attrMap = indexAttrsByName(extraAttrs);
    let loc = FIRST_CUSTOM_VARYING_LOCATION;
    for (const [name, tag] of this.#fragAttrs.entries()) {
      out.push(resolveAttrVaryingSpec({ name, tag, loc }, attrMap.get(name)));
      loc += ONE;
    }
    for (const [name, info] of this.#varyings.entries()) {
      out.push(resolveExplicitVaryingSpec(name, info, loc));
      loc += ONE;
    }
    return out;
  }

  public finalize(extras: readonly ExtraVertexAttribute[]): MaterialTslResources {
    const userUniforms = [...this.#uniforms.values()];
    const extraVertAttrs = buildMergedExtraAttrs(extras, this.#attrTypes);
    return {
      userUniforms,
      userTextures: this.#finalizeTextures(userUniforms.length > ZERO),
      vertHasUniforms: this.#vertHasUniforms,
      fragHasUniforms: this.#fragHasUniforms,
      vertTexNames: this.#vertTexNames,
      fragTexNames: this.#fragTexNames,
      extraVertAttrs,
      varyings: this.#buildVaryings(extraVertAttrs),
    };
  }
}

const collectVertHookSlots = (
  material: MaterialDescriptor,
  coord: CoordinateSystemKind,
): readonly Option.Option<TslHookInput>[] => [
  resolveSetupHookOption(material.hooks.setupPosition, coord, "vertex"),
  material.hooks.positionNode,
  resolveSetupHookOption(material.hooks.setupPositionView, coord, "vertex"),
  material.hooks.vertexNode,
  material.hooks.castShadowPositionNode,
];

const collectFragHookSlots = (
  material: MaterialDescriptor,
  spec: MaterialShaderSpec,
  coord: CoordinateSystemKind,
): readonly Option.Option<TslHookInput>[] => [
  material.hooks.maskNode,
  material.hooks.colorNode,
  material.hooks.opacityNode,
  material.hooks.normalNode,
  material.hooks.roughnessNode,
  material.hooks.metalnessNode,
  material.hooks.clearcoatNode,
  material.hooks.clearcoatRoughnessNode,
  material.hooks.aoNode,
  material.hooks.emissiveNode,
  material.hooks.backdropNode,
  material.hooks.backdropAlphaNode,
  material.hooks.outputNode,
  resolveFogHookOption(material, spec.sceneFogNode, coord),
  material.hooks.fragmentNode,
  extractMrtNormalHookInput(material.hooks.mrtNode),
  material.hooks.maskShadowNode,
  material.hooks.castShadowNode,
  Option.fromUndefinedOr(spec.customShadowNode),
];

const analyzeMaterialTsl = (
  material: MaterialDescriptor,
  spec: MaterialShaderSpec,
  extras: readonly ExtraVertexAttribute[],
): MaterialTslResources => {
  const coord = spec.coordinateSystem ?? "webgpu";
  const analyzer = new TslMaterialAnalyzer();
  for (const slot of collectVertHookSlots(material, coord)) {
    analyzer.walkHook(slot, "vertex");
  }
  for (const slot of collectFragHookSlots(material, spec, coord)) {
    analyzer.walkHook(slot, "fragment");
  }
  return analyzer.finalize(extras);
};

const resolveExtraAttrs = (layout?: VertexLayoutSchema): readonly ExtraVertexAttribute[] => {
  if (Predicate.isNotUndefined(layout)) {
    return layout.extras;
  }
  return [];
};

const buildFragContext = (
  spec: MaterialShaderSpec,
  resolved: Readonly<{
    material: MaterialDescriptor;
    toneMapping: ToneMappingKind;
    maxLights: number;
    hasMrtNormal: boolean;
    hasShadowMap: boolean;
    coord: CoordinateSystemKind;
    resources: MaterialTslResources;
  }>,
): Parameters<typeof buildMaterialFragmentWgsl>[0] => {
  let ctx: Parameters<typeof buildMaterialFragmentWgsl>[0] = resolved;
  if (Predicate.isNotUndefined(spec.sceneFogNode)) {
    ctx = { ...ctx, sceneFogNode: spec.sceneFogNode };
  }
  if (Predicate.isNotUndefined(spec.customShadowNode)) {
    ctx = { ...ctx, customShadowNode: spec.customShadowNode };
  }
  return ctx;
};

export const compileMaterialShaders = (spec: MaterialShaderSpec): CompiledMaterialShaders => {
  const material = normalizeMaterialInput(spec.material);
  const toneMapping = spec.toneMapping ?? "none";
  const maxLights = EffNumber.clamp(Math.trunc(spec.maxLights ?? MAX_MATERIAL_LIGHTS), {
    minimum: ONE,
    maximum: MAX_MATERIAL_LIGHTS,
  });
  const coord = spec.coordinateSystem ?? "webgpu";
  const resources = analyzeMaterialTsl(material, spec, resolveExtraAttrs(spec.vertexLayout));
  const hasMrtNormal =
    Option.isSome(material.hooks.mrtNode) ||
    (Predicate.isNotUndefined(spec.mrtAttachmentCount) && spec.mrtAttachmentCount > ONE);
  const vertCtx = {
    material,
    coord,
    hasInstanceMatrix: spec.hasInstanceMatrix === true,
    fullscreenQuad: spec.fullscreenQuad === true,
    resources,
  };
  const fragCtx = buildFragContext(spec, {
    material,
    toneMapping,
    maxLights,
    hasMrtNormal,
    hasShadowMap: spec.hasShadowMap === true,
    coord,
    resources,
  });
  const shadows = compileShadowShadersForPlan({
    material,
    coord,
    hasInstanceMatrix: spec.hasInstanceMatrix === true,
    resources,
  });
  return {
    vertexWgsl: buildMaterialVertexWgsl(vertCtx),
    fragmentWgsl: buildMaterialFragmentWgsl(fragCtx),
    vertexGlsl: buildMaterialVertexGlsl(vertCtx),
    fragmentGlsl: buildMaterialFragmentGlsl(fragCtx),
    ...shadows,
    userUniforms: resources.userUniforms,
    userTextures: resources.userTextures,
    onObjectUpdates: collectMaterialObjectUpdates(material),
    hasMrtNormal,
  };
};
