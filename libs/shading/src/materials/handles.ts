import { ZERO } from "@effect-three/core/numbers";
import { Option } from "effect";

import type {
  BeforeDrawHook,
  MaterialKind,
  MutableRgbColor,
  RgbColor,
  SetupFogHook,
  SetupPositionHook,
  TslHookInput,
  TslMrtHookInput,
} from "#/types.ts";

import { makeMaterial } from "./descriptors.ts";
import type { MaterialDescriptor, NodeMaterialHooks } from "./descriptors.ts";
import { packLayerHooks, pickLayerSlots, pickSlot } from "./layer-hooks.ts";
import type { MutableLayerSlots } from "./layer-hooks.ts";
import type { LightingModel } from "./lighting-model.ts";

/** @hime5 effect-three.materials.handles.hook-slots */
export interface MutableNodeHookSlots extends MutableLayerSlots {
  positionNode: TslHookInput | undefined;
  vertexNode: TslHookInput | undefined;
  fragmentNode: TslHookInput | undefined;
  colorNode: TslHookInput | undefined;
  opacityNode: TslHookInput | undefined;
  normalNode: TslHookInput | undefined;
  roughnessNode: TslHookInput | undefined;
  metalnessNode: TslHookInput | undefined;
  emissiveNode: TslHookInput | undefined;
  aoNode: TslHookInput | undefined;
  clearcoatNode: TslHookInput | undefined;
  clearcoatRoughnessNode: TslHookInput | undefined;
  outputNode: TslHookInput | undefined;
  mrtNode: TslMrtHookInput | undefined;
  maskNode: TslHookInput | undefined;
  maskShadowNode: TslHookInput | undefined;
  castShadowPositionNode: TslHookInput | undefined;
  castShadowNode: TslHookInput | undefined;
  backdropNode: TslHookInput | undefined;
  backdropAlphaNode: TslHookInput | undefined;
  setupPosition: SetupPositionHook | undefined;
  setupPositionView: SetupPositionHook | undefined;
  setupFog: SetupFogHook | undefined;
  onBeforeDraw: BeforeDrawHook | undefined;
  lightingModel: LightingModel | undefined;
}

export type ReadonlyNodeHookSlots = Readonly<MutableNodeHookSlots>;

/** @hime5 effect-three.materials.handles.options */
export type NodeMaterialHandleOptions = Readonly<
  Partial<Omit<MaterialDescriptor, "kind" | "hooks"> & MutableNodeHookSlots> & {
    readonly hooks?: Readonly<Partial<NodeMaterialHooks>>;
  }
>;

/** @hime5 effect-three.materials.handles.color-field */
type ColorField = "color" | "emissive" | "specularColor" | "sheenColor";

/** @hime5 effect-three.materials.handles.mutable-fields */
type MutableMaterialFields = {
  -readonly [
    TKey in keyof Omit<MaterialDescriptor, "kind" | "hooks" | ColorField>
  ]: MaterialDescriptor[TKey];
};

/** @hime5 effect-three.materials.handles.material-handle */
export interface NodeMaterialHandle extends MutableMaterialFields, MutableNodeHookSlots {
  readonly kind: MaterialKind;
  color: MutableRgbColor;
  emissive: MutableRgbColor;
  specularColor: MutableRgbColor;
  sheenColor: MutableRgbColor;
  needsUpdate: boolean;
  disposed: boolean;
  clone: () => NodeMaterialHandle;
  dispose: () => void;
  toDescriptor: () => MaterialDescriptor;
}

/** @hime5 effect-three.materials.handles.readonly-snapshot */
type ReadonlyMaterialSnapshot = Omit<MaterialDescriptor, "hooks"> & ReadonlyNodeHookSlots;

const copyColor = (rgb: RgbColor): MutableRgbColor => ({
  red: rgb.red,
  green: rgb.green,
  blue: rgb.blue,
});

const pickGeometrySlots = (
  options: NodeMaterialHandleOptions,
  hooks: Readonly<Partial<NodeMaterialHooks>>,
): Pick<
  MutableNodeHookSlots,
  | "positionNode"
  | "vertexNode"
  | "fragmentNode"
  | "castShadowPositionNode"
  | "castShadowNode"
  | "setupPosition"
  | "setupPositionView"
  | "setupFog"
  | "onBeforeDraw"
> => ({
  positionNode: pickSlot(options.positionNode, hooks.positionNode),
  vertexNode: pickSlot(options.vertexNode, hooks.vertexNode),
  fragmentNode: pickSlot(options.fragmentNode, hooks.fragmentNode),
  castShadowPositionNode: pickSlot(options.castShadowPositionNode, hooks.castShadowPositionNode),
  castShadowNode: pickSlot(options.castShadowNode, hooks.castShadowNode),
  setupPosition: pickSlot(options.setupPosition, hooks.setupPosition),
  setupPositionView: pickSlot(options.setupPositionView, hooks.setupPositionView),
  setupFog: pickSlot(options.setupFog, hooks.setupFog),
  onBeforeDraw: pickSlot(options.onBeforeDraw, hooks.onBeforeDraw),
});

const pickSurfaceSlots = (
  options: NodeMaterialHandleOptions,
  hooks: Readonly<Partial<NodeMaterialHooks>>,
): Pick<
  MutableNodeHookSlots,
  | "colorNode"
  | "opacityNode"
  | "normalNode"
  | "roughnessNode"
  | "metalnessNode"
  | "emissiveNode"
  | "aoNode"
  | "clearcoatNode"
  | "clearcoatRoughnessNode"
> => ({
  colorNode: pickSlot(options.colorNode, hooks.colorNode),
  opacityNode: pickSlot(options.opacityNode, hooks.opacityNode),
  normalNode: pickSlot(options.normalNode, hooks.normalNode),
  roughnessNode: pickSlot(options.roughnessNode, hooks.roughnessNode),
  metalnessNode: pickSlot(options.metalnessNode, hooks.metalnessNode),
  emissiveNode: pickSlot(options.emissiveNode, hooks.emissiveNode),
  aoNode: pickSlot(options.aoNode, hooks.aoNode),
  clearcoatNode: pickSlot(options.clearcoatNode, hooks.clearcoatNode),
  clearcoatRoughnessNode: pickSlot(options.clearcoatRoughnessNode, hooks.clearcoatRoughnessNode),
});

const pickOutputSlots = (
  options: NodeMaterialHandleOptions,
  hooks: Readonly<Partial<NodeMaterialHooks>>,
): Pick<
  MutableNodeHookSlots,
  | "outputNode"
  | "mrtNode"
  | "maskNode"
  | "maskShadowNode"
  | "backdropNode"
  | "backdropAlphaNode"
  | "lightingModel"
> => ({
  outputNode: pickSlot(options.outputNode, hooks.outputNode),
  mrtNode: pickSlot(options.mrtNode, hooks.mrtNode),
  maskNode: pickSlot(options.maskNode, hooks.maskNode),
  maskShadowNode: pickSlot(options.maskShadowNode, hooks.maskShadowNode),
  backdropNode: pickSlot(options.backdropNode, hooks.backdropNode),
  backdropAlphaNode: pickSlot(options.backdropAlphaNode, hooks.backdropAlphaNode),
  lightingModel: pickSlot(options.lightingModel, hooks.lightingModel),
});

const packGeometryHooks = (
  slots: ReadonlyNodeHookSlots,
): Pick<
  NodeMaterialHooks,
  | "positionNode"
  | "vertexNode"
  | "fragmentNode"
  | "castShadowPositionNode"
  | "castShadowNode"
  | "setupPosition"
  | "setupPositionView"
  | "setupFog"
  | "onBeforeDraw"
> => ({
  positionNode: Option.fromUndefinedOr(slots.positionNode),
  vertexNode: Option.fromUndefinedOr(slots.vertexNode),
  fragmentNode: Option.fromUndefinedOr(slots.fragmentNode),
  castShadowPositionNode: Option.fromUndefinedOr(slots.castShadowPositionNode),
  castShadowNode: Option.fromUndefinedOr(slots.castShadowNode),
  setupPosition: Option.fromUndefinedOr(slots.setupPosition),
  setupPositionView: Option.fromUndefinedOr(slots.setupPositionView),
  setupFog: Option.fromUndefinedOr(slots.setupFog),
  onBeforeDraw: Option.fromUndefinedOr(slots.onBeforeDraw),
});

const packSurfaceHooks = (
  slots: ReadonlyNodeHookSlots,
): Pick<
  NodeMaterialHooks,
  | "colorNode"
  | "opacityNode"
  | "normalNode"
  | "roughnessNode"
  | "metalnessNode"
  | "emissiveNode"
  | "aoNode"
  | "clearcoatNode"
  | "clearcoatRoughnessNode"
> => ({
  colorNode: Option.fromUndefinedOr(slots.colorNode),
  opacityNode: Option.fromUndefinedOr(slots.opacityNode),
  normalNode: Option.fromUndefinedOr(slots.normalNode),
  roughnessNode: Option.fromUndefinedOr(slots.roughnessNode),
  metalnessNode: Option.fromUndefinedOr(slots.metalnessNode),
  emissiveNode: Option.fromUndefinedOr(slots.emissiveNode),
  aoNode: Option.fromUndefinedOr(slots.aoNode),
  clearcoatNode: Option.fromUndefinedOr(slots.clearcoatNode),
  clearcoatRoughnessNode: Option.fromUndefinedOr(slots.clearcoatRoughnessNode),
});

const packOutputHooks = (
  slots: ReadonlyNodeHookSlots,
): Pick<
  NodeMaterialHooks,
  | "outputNode"
  | "mrtNode"
  | "maskNode"
  | "maskShadowNode"
  | "backdropNode"
  | "backdropAlphaNode"
  | "lightingModel"
> => ({
  outputNode: Option.fromUndefinedOr(slots.outputNode),
  mrtNode: Option.fromUndefinedOr(slots.mrtNode),
  maskNode: Option.fromUndefinedOr(slots.maskNode),
  maskShadowNode: Option.fromUndefinedOr(slots.maskShadowNode),
  backdropNode: Option.fromUndefinedOr(slots.backdropNode),
  backdropAlphaNode: Option.fromUndefinedOr(slots.backdropAlphaNode),
  lightingModel: Option.fromUndefinedOr(slots.lightingModel),
});

const hooksFromSlots = (slots: ReadonlyNodeHookSlots): NodeMaterialHooks => ({
  ...packGeometryHooks(slots),
  ...packSurfaceHooks(slots),
  ...packOutputHooks(slots),
  ...packLayerHooks(slots),
});

const extractCoreState = (
  base: MaterialDescriptor,
): Omit<MaterialDescriptor, "hooks" | ColorField> & Record<ColorField, MutableRgbColor> => {
  const { hooks: _ignored, ...rest } = base;
  return {
    ...rest,
    color: copyColor(base.color),
    emissive: copyColor(base.emissive),
    specularColor: copyColor(base.specularColor),
    sheenColor: copyColor(base.sheenColor),
  };
};

const handleToDescriptor = (snapshot: ReadonlyMaterialSnapshot): MaterialDescriptor =>
  makeMaterial(snapshot.kind, {
    ...snapshot,
    color: copyColor(snapshot.color),
    emissive: copyColor(snapshot.emissive),
    specularColor: copyColor(snapshot.specularColor),
    sheenColor: copyColor(snapshot.sheenColor),
    hooks: hooksFromSlots(snapshot),
  });

const createMaterialHandle = (
  kind: MaterialKind,
  options: NodeMaterialHandleOptions = {},
): NodeMaterialHandle => {
  const { hooks, ...rest } = options;
  const resolvedHooks = hooks ?? {};
  const base = makeMaterial(kind, rest);
  const handle: NodeMaterialHandle = {
    ...extractCoreState(base),
    ...pickGeometrySlots(options, resolvedHooks),
    ...pickSurfaceSlots(options, resolvedHooks),
    ...pickOutputSlots(options, resolvedHooks),
    ...pickLayerSlots(options, resolvedHooks),
    needsUpdate: false,
    disposed: false,
    clone(): NodeMaterialHandle {
      return createMaterialHandle(handle.kind, {
        ...handle,
        color: copyColor(handle.color),
        emissive: copyColor(handle.emissive),
        specularColor: copyColor(handle.specularColor),
        sheenColor: copyColor(handle.sheenColor),
      });
    },
    dispose(): void {
      handle.disposed = true;
    },
    toDescriptor(): MaterialDescriptor {
      return handleToDescriptor(handle);
    },
  };
  return handle;
};

export const createNodeMaterial = (options: NodeMaterialHandleOptions = {}): NodeMaterialHandle =>
  createMaterialHandle("node", options);

export const createMeshBasicNodeMaterial = (
  options: NodeMaterialHandleOptions = {},
): NodeMaterialHandle => createMaterialHandle("basic", options);

export const createMeshStandardNodeMaterial = (
  options: NodeMaterialHandleOptions = {},
): NodeMaterialHandle => createMaterialHandle("standard", options);

export const createMeshPhysicalNodeMaterial = (
  options: NodeMaterialHandleOptions = {},
): NodeMaterialHandle => createMaterialHandle("physical", options);

export const createLineBasicNodeMaterial = (
  options: NodeMaterialHandleOptions = {},
): NodeMaterialHandle => createMaterialHandle("line-basic", options);

export const createLineDashedNodeMaterial = (
  options: NodeMaterialHandleOptions = {},
): NodeMaterialHandle => createMaterialHandle("line-dashed", options);

export const createSpriteNodeMaterial = (
  options: NodeMaterialHandleOptions = {},
): NodeMaterialHandle => createMaterialHandle("sprite", { transparent: true, ...options });

export const createPointsNodeMaterial = (
  options: NodeMaterialHandleOptions = {},
): NodeMaterialHandle => createMaterialHandle("points", { transparent: true, ...options });

export const createMeshLambertNodeMaterial = (
  options: NodeMaterialHandleOptions = {},
): NodeMaterialHandle => createMaterialHandle("lambert", options);

export const createMeshPhongNodeMaterial = (
  options: NodeMaterialHandleOptions = {},
): NodeMaterialHandle => createMaterialHandle("phong", options);

export const createMeshToonNodeMaterial = (
  options: NodeMaterialHandleOptions = {},
): NodeMaterialHandle => createMaterialHandle("toon", options);

export const createMeshNormalNodeMaterial = (
  options: NodeMaterialHandleOptions = {},
): NodeMaterialHandle => createMaterialHandle("normal", options);

export const createMeshMatcapNodeMaterial = (
  options: NodeMaterialHandleOptions = {},
): NodeMaterialHandle => createMaterialHandle("matcap", options);

export const createShadowNodeMaterial = (
  options: NodeMaterialHandleOptions = {},
): NodeMaterialHandle =>
  createMaterialHandle("shadow", {
    transparent: true,
    color: { red: ZERO, green: ZERO, blue: ZERO },
    ...options,
  });
