import { NOTHING } from "@effect-three/numbers";
import { tslPositionWorld } from "@effect-three/tsl/tsl";
import { Array as EffArray, Option } from "effect";

import type { ClipCut, ClipPlanes, TslHookInput } from "#/renderer/contract.ts";

/** @hime5 effect-three.renderer.clip-node.nodes */
const NODES = new WeakMap<ClipCut, Map<string, Option.Option<TslHookInput>>>();

type KeptTest = ReturnType<ReturnType<typeof tslPositionWorld>["greaterThanEqual"]>;

const isKept = (cut: ClipCut): KeptTest =>
  tslPositionWorld().dot(cut.xyz).add(cut.ww).greaterThanEqual(NOTHING);

const keptBy = (
  cuts: readonly ClipCut[],
  join: (kept: KeptTest, test: KeptTest) => KeptTest,
): Option.Option<KeptTest> =>
  EffArray.match(EffArray.map(isKept)(cuts), {
    onEmpty: () => Option.none(),
    onNonEmpty: ([head, ...rest]) => Option.some(EffArray.reduce(rest, head, join)),
  });

const keptByBoth = (
  left: Option.Option<KeptTest>,
  right: Option.Option<KeptTest>,
): Option.Option<KeptTest> => {
  if (Option.isNone(left) || Option.isNone(right)) {
    return Option.orElse(left, () => right);
  }
  return Option.some(left.value.and(right.value));
};

const makeClipNode = ({ unions, intersections }: ClipPlanes): Option.Option<TslHookInput> =>
  keptByBoth(
    keptBy(unions, (kept, test) => kept.and(test)),
    keptBy(intersections, (kept, test) => kept.or(test)),
  );

const planesKey = ({ unions, intersections }: ClipPlanes): string => {
  const names = EffArray.map((cut: ClipCut) => cut.name);
  return `${EffArray.join(names(unions), ",")}|${EffArray.join(names(intersections), ",")}`;
};

export const clipNodeOf = (clipping: ClipPlanes): Option.Option<TslHookInput> =>
  EffArray.last([...clipping.unions, ...clipping.intersections]).pipe(
    Option.flatMap((last) =>
      NODES.getOrInsertComputed(last, () => new Map()).getOrInsertComputed(
        planesKey(clipping),
        () => makeClipNode(clipping),
      ),
    ),
  );
