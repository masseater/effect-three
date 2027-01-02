import type { frustumFromProjection } from "@effect-three/math/math";
import { NOTHING } from "@effect-three/numbers";
import { freshName, tslUniform } from "@effect-three/tsl/tsl";
import { Array as EffArray, Predicate, pipe } from "effect";

import type { ClipCut, ClipPlanes } from "#/renderer/contract.ts";
import type { MutableNodeProbe, MutableVisitContext } from "#/renderer/scene-input/index.ts";

type ClippingPlane = ReturnType<typeof frustumFromProjection>[number];

/** @hime5 effect-three.renderer.clip-planes.cuts */
const CUTS = new WeakMap<object, Map<number, ClipCut>>();

const isClippingPlane = Predicate.compose(
  Predicate.isObject,
  (value): value is ClippingPlane & typeof value => "normal" in value && "constant" in value,
);

const cutFor = (group: object, slot: number): ClipCut =>
  CUTS.getOrInsertComputed(group, () => new Map()).getOrInsertComputed(slot, () =>
    tslUniform<readonly [number, number, number, number]>(
      [NOTHING, NOTHING, NOTHING, NOTHING],
      "vec4",
      freshName("uClipPlane"),
    ),
  );

const cutsOf = (group: MutableNodeProbe): readonly ClipCut[] => {
  const cuts: ClipCut[] = [];
  if (!EffArray.isArray(group.clippingPlanes)) {
    return cuts;
  }
  for (const plane of pipe(group.clippingPlanes, EffArray.filter(isClippingPlane))) {
    const cut = cutFor(group, cuts.length);
    cut.value = [plane.normal.x, plane.normal.y, plane.normal.zz, plane.constant];
    cuts.push(cut);
  }
  return cuts;
};

const isClipping = (
  node: MutableNodeProbe,
  { casters }: Pick<MutableVisitContext, "casters">,
): boolean =>
  node.isClippingGroup === true &&
  node.enabled === true &&
  (casters === "any" || node.clipShadows === true);

export const enterClipping = (
  node: MutableNodeProbe,
  ctx: Pick<MutableVisitContext, "casters" | "clipping">,
): ClipPlanes => {
  const { clipping } = ctx;
  if (!isClipping(node, ctx)) {
    return clipping;
  }
  const cuts = cutsOf(node);
  if (node.clipIntersection === true) {
    return { ...clipping, intersections: [...clipping.intersections, ...cuts] };
  }
  return { ...clipping, unions: [...clipping.unions, ...cuts] };
};
