import { NOTHING, WHOLE } from "@effect-three/numbers";
import { layerTest } from "@effect-three/spatial/scene";
import { Predicate } from "effect";

import type { MutableNodeProbe, MutableVisitContext } from "#/renderer/scene-input/index.ts";

import { enterClipping } from "./clip-planes.ts";

const readNodeLayerMask = (node: MutableNodeProbe): number => {
  const { layers } = node;
  if (Predicate.isNumber(layers)) {
    return layers;
  }
  if (Predicate.isObject(layers) && Predicate.isNumber(layers["mask"])) {
    return layers["mask"];
  }
  return WHOLE;
};

export const asNumberOr = (val: unknown, fallback: number): number => {
  if (Predicate.isNumber(val)) {
    return val;
  }
  return fallback;
};

export const isOnLayers = (
  node: MutableNodeProbe,
  { layersMask }: Pick<MutableVisitContext, "layersMask">,
): boolean => layerTest(readNodeLayerMask(node), layersMask);

export const enterGroup = (
  node: MutableNodeProbe,
  ctx: MutableVisitContext,
): MutableVisitContext => {
  if (node.isGroup !== true || !isOnLayers(node, ctx)) {
    return ctx;
  }
  return {
    ...ctx,
    groupOrder: asNumberOr(node.renderOrder, NOTHING),
    clipping: enterClipping(node, ctx),
  };
};
