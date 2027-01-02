import { Option, Predicate, flow } from "effect";

import type { TslHookInput } from "#/types.ts";

/** @hime5 effect-three.materials.layer-hooks.hooks */
export interface LayerNodeHooks {
  readonly clipNode: Option.Option<TslHookInput>;
  readonly clipAlphaNode: Option.Option<TslHookInput>;
  readonly clipDistanceNode: Option.Option<TslHookInput>;
  readonly clipDistanceTailNode: Option.Option<TslHookInput>;
  readonly coverageNode: Option.Option<TslHookInput>;
  readonly vertexColorNode: Option.Option<TslHookInput>;
  readonly tangentNode: Option.Option<TslHookInput>;
  readonly depthNode: Option.Option<TslHookInput>;
  readonly specularNode: Option.Option<TslHookInput>;
  readonly shininessNode: Option.Option<TslHookInput>;
  readonly alphaTestNode: Option.Option<TslHookInput>;
  readonly lightMapNode: Option.Option<TslHookInput>;
  readonly diffuseRoughnessNode: Option.Option<TslHookInput>;
  readonly retroreflectivityNode: Option.Option<TslHookInput>;
  readonly clearcoatNormalNode: Option.Option<TslHookInput>;
  readonly sheenNode: Option.Option<TslHookInput>;
  readonly sheenRoughnessNode: Option.Option<TslHookInput>;
  readonly iridescenceNode: Option.Option<TslHookInput>;
  readonly iridescenceIorNode: Option.Option<TslHookInput>;
  readonly iridescenceThicknessNode: Option.Option<TslHookInput>;
  readonly specularIntensityNode: Option.Option<TslHookInput>;
  readonly specularColorNode: Option.Option<TslHookInput>;
  readonly iorNode: Option.Option<TslHookInput>;
  readonly anisotropyNode: Option.Option<TslHookInput>;
  readonly transmissionNode: Option.Option<TslHookInput>;
  readonly thicknessNode: Option.Option<TslHookInput>;
  readonly attenuationDistanceNode: Option.Option<TslHookInput>;
  readonly attenuationColorNode: Option.Option<TslHookInput>;
  readonly dispersionNode: Option.Option<TslHookInput>;
  readonly envNode: Option.Option<TslHookInput>;
  readonly rotationNode: Option.Option<TslHookInput>;
  readonly scaleNode: Option.Option<TslHookInput>;
  readonly sizeNode: Option.Option<TslHookInput>;
  readonly offsetNode: Option.Option<TslHookInput>;
  readonly dashScaleNode: Option.Option<TslHookInput>;
  readonly dashSizeNode: Option.Option<TslHookInput>;
  readonly gapSizeNode: Option.Option<TslHookInput>;
  readonly finishNode: Option.Option<TslHookInput>;
}

/** @hime5 effect-three.materials.layer-hooks.slots */
export type MutableLayerSlots = {
  -readonly [TKey in keyof LayerNodeHooks]: TslHookInput | undefined;
};

const slotOf = <TVal>(
  direct: TVal | undefined,
  fromHooks: Option.Option<TVal> | undefined,
): Option.Option<TVal> => {
  if (Predicate.isNotUndefined(direct)) {
    return Option.some(direct);
  }
  return fromHooks ?? Option.none();
};

export const pickSlot = flow(slotOf, Option.getOrUndefined);

export const pickLayerSlots = (
  options: Readonly<Partial<MutableLayerSlots>>,
  hooks: Partial<LayerNodeHooks>,
): MutableLayerSlots => ({
  clipNode: pickSlot(options.clipNode, hooks.clipNode),
  clipAlphaNode: pickSlot(options.clipAlphaNode, hooks.clipAlphaNode),
  clipDistanceNode: pickSlot(options.clipDistanceNode, hooks.clipDistanceNode),
  clipDistanceTailNode: pickSlot(options.clipDistanceTailNode, hooks.clipDistanceTailNode),
  coverageNode: pickSlot(options.coverageNode, hooks.coverageNode),
  vertexColorNode: pickSlot(options.vertexColorNode, hooks.vertexColorNode),
  tangentNode: pickSlot(options.tangentNode, hooks.tangentNode),
  depthNode: pickSlot(options.depthNode, hooks.depthNode),
  specularNode: pickSlot(options.specularNode, hooks.specularNode),
  shininessNode: pickSlot(options.shininessNode, hooks.shininessNode),
  alphaTestNode: pickSlot(options.alphaTestNode, hooks.alphaTestNode),
  lightMapNode: pickSlot(options.lightMapNode, hooks.lightMapNode),
  diffuseRoughnessNode: pickSlot(options.diffuseRoughnessNode, hooks.diffuseRoughnessNode),
  retroreflectivityNode: pickSlot(options.retroreflectivityNode, hooks.retroreflectivityNode),
  clearcoatNormalNode: pickSlot(options.clearcoatNormalNode, hooks.clearcoatNormalNode),
  sheenNode: pickSlot(options.sheenNode, hooks.sheenNode),
  sheenRoughnessNode: pickSlot(options.sheenRoughnessNode, hooks.sheenRoughnessNode),
  iridescenceNode: pickSlot(options.iridescenceNode, hooks.iridescenceNode),
  iridescenceIorNode: pickSlot(options.iridescenceIorNode, hooks.iridescenceIorNode),
  iridescenceThicknessNode: pickSlot(
    options.iridescenceThicknessNode,
    hooks.iridescenceThicknessNode,
  ),
  specularIntensityNode: pickSlot(options.specularIntensityNode, hooks.specularIntensityNode),
  specularColorNode: pickSlot(options.specularColorNode, hooks.specularColorNode),
  iorNode: pickSlot(options.iorNode, hooks.iorNode),
  anisotropyNode: pickSlot(options.anisotropyNode, hooks.anisotropyNode),
  transmissionNode: pickSlot(options.transmissionNode, hooks.transmissionNode),
  thicknessNode: pickSlot(options.thicknessNode, hooks.thicknessNode),
  attenuationDistanceNode: pickSlot(options.attenuationDistanceNode, hooks.attenuationDistanceNode),
  attenuationColorNode: pickSlot(options.attenuationColorNode, hooks.attenuationColorNode),
  dispersionNode: pickSlot(options.dispersionNode, hooks.dispersionNode),
  envNode: pickSlot(options.envNode, hooks.envNode),
  rotationNode: pickSlot(options.rotationNode, hooks.rotationNode),
  scaleNode: pickSlot(options.scaleNode, hooks.scaleNode),
  sizeNode: pickSlot(options.sizeNode, hooks.sizeNode),
  offsetNode: pickSlot(options.offsetNode, hooks.offsetNode),
  dashScaleNode: pickSlot(options.dashScaleNode, hooks.dashScaleNode),
  dashSizeNode: pickSlot(options.dashSizeNode, hooks.dashSizeNode),
  gapSizeNode: pickSlot(options.gapSizeNode, hooks.gapSizeNode),
  finishNode: pickSlot(options.finishNode, hooks.finishNode),
});

export const packLayerHooks = (slots: Readonly<Partial<MutableLayerSlots>>): LayerNodeHooks => ({
  clipNode: Option.fromUndefinedOr(slots.clipNode),
  clipAlphaNode: Option.fromUndefinedOr(slots.clipAlphaNode),
  clipDistanceNode: Option.fromUndefinedOr(slots.clipDistanceNode),
  clipDistanceTailNode: Option.fromUndefinedOr(slots.clipDistanceTailNode),
  coverageNode: Option.fromUndefinedOr(slots.coverageNode),
  vertexColorNode: Option.fromUndefinedOr(slots.vertexColorNode),
  tangentNode: Option.fromUndefinedOr(slots.tangentNode),
  depthNode: Option.fromUndefinedOr(slots.depthNode),
  specularNode: Option.fromUndefinedOr(slots.specularNode),
  shininessNode: Option.fromUndefinedOr(slots.shininessNode),
  alphaTestNode: Option.fromUndefinedOr(slots.alphaTestNode),
  lightMapNode: Option.fromUndefinedOr(slots.lightMapNode),
  diffuseRoughnessNode: Option.fromUndefinedOr(slots.diffuseRoughnessNode),
  retroreflectivityNode: Option.fromUndefinedOr(slots.retroreflectivityNode),
  clearcoatNormalNode: Option.fromUndefinedOr(slots.clearcoatNormalNode),
  sheenNode: Option.fromUndefinedOr(slots.sheenNode),
  sheenRoughnessNode: Option.fromUndefinedOr(slots.sheenRoughnessNode),
  iridescenceNode: Option.fromUndefinedOr(slots.iridescenceNode),
  iridescenceIorNode: Option.fromUndefinedOr(slots.iridescenceIorNode),
  iridescenceThicknessNode: Option.fromUndefinedOr(slots.iridescenceThicknessNode),
  specularIntensityNode: Option.fromUndefinedOr(slots.specularIntensityNode),
  specularColorNode: Option.fromUndefinedOr(slots.specularColorNode),
  iorNode: Option.fromUndefinedOr(slots.iorNode),
  anisotropyNode: Option.fromUndefinedOr(slots.anisotropyNode),
  transmissionNode: Option.fromUndefinedOr(slots.transmissionNode),
  thicknessNode: Option.fromUndefinedOr(slots.thicknessNode),
  attenuationDistanceNode: Option.fromUndefinedOr(slots.attenuationDistanceNode),
  attenuationColorNode: Option.fromUndefinedOr(slots.attenuationColorNode),
  dispersionNode: Option.fromUndefinedOr(slots.dispersionNode),
  envNode: Option.fromUndefinedOr(slots.envNode),
  rotationNode: Option.fromUndefinedOr(slots.rotationNode),
  scaleNode: Option.fromUndefinedOr(slots.scaleNode),
  sizeNode: Option.fromUndefinedOr(slots.sizeNode),
  offsetNode: Option.fromUndefinedOr(slots.offsetNode),
  dashScaleNode: Option.fromUndefinedOr(slots.dashScaleNode),
  dashSizeNode: Option.fromUndefinedOr(slots.dashSizeNode),
  gapSizeNode: Option.fromUndefinedOr(slots.gapSizeNode),
  finishNode: Option.fromUndefinedOr(slots.finishNode),
});
