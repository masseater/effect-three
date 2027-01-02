import { FOUR, ONE, THREE, TWO, ZERO } from "@effect-three/numbers";
import { lookupTslResource } from "@effect-three/tsl/tsl";
import { Option, Predicate, String as EffString } from "effect";

import type { CoordinateSystemKind, MaterialDescriptor, TslHookInput } from "#/types.ts";

import { lightingModelNodes } from "./custom-lighting.ts";
import {
  buildMergedExtraAttrs,
  resolveAttrVaryingSpec,
  resolveExplicitVaryingSpec,
  viewportKindOf,
} from "./material-tsl-aliases.ts";
import type {
  CustomVaryingSpec,
  ExtraVertexAttribute,
  MaterialTslResources,
} from "./material-tsl-aliases.ts";
import { checkTextureValueIsDepth, childAstNodes, resolveTexOpKind } from "./material-tsl-ast.ts";
import {
  extractAttachedStatements,
  extractHookAstNode,
  extractMrtNormalHookInput,
  isAstNode,
  readsIntegers,
  resolveFogHookOption,
  resolveSetupHookOption,
  texelRead,
} from "./material-tsl-hooks.ts";
import type {
  HookStage,
  TslAstParam,
  TslStatementLike,
  UserTextureBinding,
  UserTextureKind,
  UserUniformBinding,
} from "./material-tsl-hooks.ts";
import { resolveKeyedLightUniform } from "./material-tsl-light-bindings.ts";
import type { CustomLightNodeSpec } from "./material-tsl-light-bindings.ts";
import { displacementNode, layerHookSlots, rawGeometry, surfaceMapNodes } from "./surface-maps.ts";

export type { CustomLightNodeSpec } from "./material-tsl-light-bindings.ts";

/** @hime5 effect-three.renderer.material-analyzer.first-custom-varying-loc */
const FIRST_CUSTOM_VARYING_LOCATION = 4;

/** @hime5 effect-three.renderer.material-analyzer.std-attr-names */
const BUILTIN_ATTR_NAMES: ReadonlySet<string> = new Set([
  "position",
  "normal",
  "uv",
  "aPosition",
  "aNormal",
  "aUv",
]);

/** @hime5 effect-three.renderer.material-analyzer.raw-geometry */
const RAW_GEOMETRY: Readonly<Record<string, Parameters<typeof rawGeometry>[0]>> = {
  positionGeometry: "position",
  normalGeometry: "normal",
  normalLocal: "normal",
};

/** @hime5 effect-three.renderer.material-analyzer.tex-kind-rank */
const TEX_KIND_RANK: Readonly<Record<UserTextureKind, number>> = {
  "2d": ZERO,
  cube: ONE,
  "2d-array": TWO,
  "depth-compare": THREE,
  "cube-compare": THREE,
  storage: FOUR,
};

/** @hime5 effect-three.renderer.material-analyzer.tex-accum */
interface TexAccumEntry {
  readonly name: string;
  kind: UserTextureKind;
  needsSampler: boolean;
  isDepthSampled: boolean;
  storageFormat: string;
  getTexture: () => unknown;
}

/** @hime5 effect-three.renderer.material-analyzer.hook-options */
export interface MaterialAnalyzeSpec {
  readonly coordinateSystem?: CoordinateSystemKind;
  readonly vertexLayout?: object;
  readonly sceneFogNode?: TslHookInput;
  readonly lightShadowNodes?: readonly CustomLightNodeSpec[];
  readonly customLightNodes?: readonly CustomLightNodeSpec[];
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
    } else if (Option.isSome(viewportKindOf(spec.name))) {
      getter = (): unknown => spec.name;
    }
    const isVpDepth = spec.name === "tsl_viewport_depth_texture";
    this.#mergeTextureEntry(spec, {
      getter,
      storageFormat,
      depthSampled: spec.kind === "2d" && (isVpDepth || checkTextureValueIsDepth(getter())),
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

  #markStageUniform(stage: HookStage): void {
    if (stage === "vertex") {
      this.#vertHasUniforms = true;
    } else {
      this.#fragHasUniforms = true;
    }
  }

  #recordUniform(ast: Extract<TslAstParam, { readonly op: "uniform" }>, stage: HookStage): void {
    this.#markStageUniform(stage);
    this.#uniforms.getOrInsertComputed(ast.name, () => resolveUniformBinding(ast));
  }

  #recordRawGeometry(name: string, stage: HookStage): void {
    const raw = RAW_GEOMETRY[name];
    if (stage === "fragment" && Predicate.isNotUndefined(raw)) {
      this.walkHook(Option.some(rawGeometry(raw)), stage);
    }
    if (stage === "vertex" && EffString.includes("angentView")(name)) {
      this.#recordAttribute("tangent", "vec4", stage);
    }
  }

  #recordBuiltinLeaf(
    ast: Extract<TslAstParam, { readonly op: "builtin" }>,
    stage: HookStage,
  ): void {
    if (ast.name === "viewportLinearDepth") {
      this.#recordTexture({
        astOrName: "tsl_viewport_depth_texture",
        name: "tsl_viewport_depth_texture",
        kind: "2d",
        needsSampler: true,
        stage,
      });
      return;
    }
    if (
      (ast.name === "lightPosition" ||
        ast.name === "lightTargetPosition" ||
        ast.name === "lightShadowMatrix") &&
      Predicate.isNotUndefined(ast.key) &&
      ast.key !== ""
    ) {
      const targetName = `tsl_${ast.name}_${ast.key}`;
      const builtinName = ast.name;
      this.#markStageUniform(stage);
      this.#uniforms.getOrInsertComputed(targetName, () =>
        resolveKeyedLightUniform({ builtinName, targetName, ast }),
      );
    }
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
    } else if (ast.op === "builtin") {
      this.#recordRawGeometry(ast.name, stage);
      this.#recordBuiltinLeaf(ast, stage);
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
      const read = texelRead(item.getTexture(), item.isDepthSampled);
      const needsSampler = item.kind !== "storage" && item.needsSampler && !readsIntegers(read);
      out.push({
        name: item.name,
        kind: item.kind,
        binding,
        getTexture: item.getTexture,
        needsSampler,
        isDepthSampled: item.isDepthSampled,
        storageFormat: item.storageFormat,
        read,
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

  public finalize(
    extras: readonly ExtraVertexAttribute[],
    isComplete: boolean,
  ): MaterialTslResources {
    const userUniforms = [...this.#uniforms.values()];
    const extraVertAttrs = buildMergedExtraAttrs(extras, this.#attrTypes, isComplete);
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
  displacementNode(material),
];

const collectCustomLightSlots = (
  nodes: readonly CustomLightNodeSpec[] | undefined,
): readonly Option.Option<TslHookInput>[] => {
  const out: Option.Option<TslHookInput>[] = [];
  for (const entry of nodes ?? []) {
    out.push(Option.some(entry.node));
  }
  return out;
};

const collectFragHookSlots = (
  material: MaterialDescriptor,
  spec: MaterialAnalyzeSpec,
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
  ...lightingModelNodes(material),
  ...layerHookSlots(material),
  ...surfaceMapNodes(material),
  ...collectCustomLightSlots(spec.customLightNodes),
  ...collectCustomLightSlots(spec.lightShadowNodes),
];

export const analyzeMaterialTsl = (
  material: MaterialDescriptor,
  spec: MaterialAnalyzeSpec,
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
  return analyzer.finalize(extras, Predicate.isNotUndefined(spec.vertexLayout));
};
