import { LONE_ITEM } from "@effect-three/numbers";
import { Option, Predicate } from "effect";

import { lightLayoutFor } from "#/renderer/frame-state/index.ts";
import type { LightLayout } from "#/renderer/frame-state/index.ts";
import type { CoordinateSystemKind, MaterialInput, ToneMappingKind } from "#/types.ts";

import { buildMaterialFragmentGlsl, buildMaterialVertexGlsl } from "./material-glsl-builder.ts";
import { collectMaterialObjectUpdates } from "./material-hooks-key.ts";
import type { TslHookInput, UserTextureBinding, UserUniformBinding } from "./material-hooks-key.ts";
import { compileShadowShadersForPlan } from "./material-shadow-shaders.ts";
import { normalizeMaterialInput } from "./material-tsl-aliases.ts";
import type { ExtraVertexAttribute, VertexLayoutSchema } from "./material-tsl-aliases.ts";
import { analyzeMaterialTsl } from "./material-tsl-analyzer.ts";
import type { CustomLightNodeSpec } from "./material-tsl-analyzer.ts";
import { buildMaterialFragmentWgsl, buildMaterialVertexWgsl } from "./material-wgsl-builder.ts";

/** @hime5 effect-three.renderer.material-shaders.spec */
export interface MaterialShaderSpec {
  readonly material: MaterialInput;
  readonly toneMapping?: ToneMappingKind;
  readonly lightLayout?: LightLayout;
  readonly vertexLayout?: VertexLayoutSchema;
  readonly mrtAttachmentCount?: number;
  readonly sceneFogNode?: TslHookInput;
  readonly coordinateSystem?: CoordinateSystemKind;
  readonly hasInstanceMatrix?: boolean;
  readonly fullscreenQuad?: boolean;
  readonly lightShadowNodes?: readonly CustomLightNodeSpec[];
  readonly customLightNodes?: readonly CustomLightNodeSpec[];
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

const resolveExtraAttrs = (layout?: VertexLayoutSchema): readonly ExtraVertexAttribute[] => {
  if (Predicate.isNotUndefined(layout)) {
    return layout.extras;
  }
  return [];
};

const buildFragContext = (
  spec: MaterialShaderSpec,
  resolved: Parameters<typeof buildMaterialFragmentWgsl>[0],
): Parameters<typeof buildMaterialFragmentWgsl>[0] => {
  let ctx = resolved;
  if (Predicate.isNotUndefined(spec.sceneFogNode)) {
    ctx = { ...ctx, sceneFogNode: spec.sceneFogNode };
  }
  if (Predicate.isNotUndefined(spec.lightShadowNodes)) {
    ctx = { ...ctx, lightShadowNodes: spec.lightShadowNodes };
  }
  if (Predicate.isNotUndefined(spec.customLightNodes)) {
    ctx = { ...ctx, customLightNodes: spec.customLightNodes };
  }
  return ctx;
};

export const compileMaterialShaders = (spec: MaterialShaderSpec): CompiledMaterialShaders => {
  const material = normalizeMaterialInput(spec.material);
  const toneMapping = spec.toneMapping ?? "none";
  const coord = spec.coordinateSystem ?? "webgpu";
  const resources = analyzeMaterialTsl(material, spec, resolveExtraAttrs(spec.vertexLayout));
  const hasMrtNormal =
    Option.isSome(material.hooks.mrtNode) ||
    (Predicate.isNotUndefined(spec.mrtAttachmentCount) && spec.mrtAttachmentCount > LONE_ITEM);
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
    lightLayout: spec.lightLayout ?? lightLayoutFor(),
    hasMrtNormal,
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
    onObjectUpdates: collectMaterialObjectUpdates(material, spec),
    hasMrtNormal,
  };
};
