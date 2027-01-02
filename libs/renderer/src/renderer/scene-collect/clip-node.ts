import { NOTHING, NO_ITEMS, TWICE, VEC4_SIZE, WHOLE } from "@effect-three/numbers";
import {
  tslFloat,
  tslFwidth,
  tslPositionWorld,
  tslSmoothstep,
  tslVec4,
} from "@effect-three/tsl/tsl";
import { Array as EffArray, Option } from "effect";

import type { ClipCut, ClipPlanes, TslHookInput } from "#/renderer/contract.ts";

/** @hime5 effect-three.renderer.clip-node.nodes */
const NODES = new WeakMap<ClipCut, Map<string, Option.Option<TslHookInput>>>();

/** @hime5 effect-three.renderer.clip-node.alpha-nodes */
const ALPHA_NODES = new WeakMap<ClipCut, Map<string, Option.Option<TslHookInput>>>();

/** @hime5 effect-three.renderer.clip-node.gap-nodes */
const GAP_NODES = new WeakMap<ClipCut, Map<string, Option.Option<TslHookInput>>>();

type SmoothedKeep = ReturnType<typeof tslSmoothstep>;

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

const smoothedKeep = (cut: ClipCut): SmoothedKeep => {
  const distance = tslPositionWorld().dot(cut.xyz).add(cut.ww);
  const slope = tslFwidth(distance).div(TWICE);
  return tslSmoothstep(slope.negate(), slope, distance);
};

const shareLeft = ({ unions, intersections }: ClipPlanes): TslHookInput => {
  const kept = EffArray.reduce(unions, tslFloat(WHOLE), (share, cut) =>
    tslFloat(share.mul(smoothedKeep(cut))),
  );
  if (intersections.length === NO_ITEMS) {
    return kept;
  }
  const lost = EffArray.reduce(intersections, tslFloat(WHOLE), (share, cut) =>
    tslFloat(share.mul(smoothedKeep(cut).oneMinus())),
  );
  return kept.mul(lost.oneMinus());
};

/** @hime5 effect-three.renderer.clip-node.most-hardware-cuts */
const MOST_HARDWARE_CUTS = 8;

const gapTo = (cut: ClipCut): ReturnType<typeof tslFloat> =>
  tslFloat(tslPositionWorld().dot(cut.xyz).add(cut.ww));

const gapsOf = (cuts: readonly ClipCut[]): TslHookInput => {
  const [first = tslFloat(WHOLE), second = first, third = first, fourth = first] =
    EffArray.map(gapTo)(cuts);
  return tslVec4(first, second, third, fourth);
};

const rememberedNode = (
  clipping: ClipPlanes,
  spec: Readonly<{
    store: WeakMap<ClipCut, Map<string, Option.Option<TslHookInput>>>;
    make: (clipping: ClipPlanes) => Option.Option<TslHookInput>;
  }>,
): Option.Option<TslHookInput> =>
  EffArray.last([...clipping.unions, ...clipping.intersections]).pipe(
    Option.flatMap((last) =>
      spec.store
        .getOrInsertComputed(last, () => new Map())
        .getOrInsertComputed(planesKey(clipping), () => spec.make(clipping)),
    ),
  );

export const clipNodeOf = (clipping: ClipPlanes): Option.Option<TslHookInput> =>
  rememberedNode(clipping, { store: NODES, make: makeClipNode });

export const clipAlphaNodeOf = (clipping: ClipPlanes): Option.Option<TslHookInput> =>
  rememberedNode(clipping, {
    store: ALPHA_NODES,
    make: (planes) => Option.some(shareLeft(planes)),
  });

/** @hime5 effect-three.renderer.clip-node.hardware-cut */
interface HardwareCut {
  readonly left: ClipPlanes;
  readonly clipDistanceNode: Option.Option<TslHookInput>;
  readonly clipDistanceTailNode: Option.Option<TslHookInput>;
}

const rememberedGaps = (cuts: readonly ClipCut[]): Option.Option<TslHookInput> =>
  rememberedNode(
    { unions: cuts, intersections: [] },
    { store: GAP_NODES, make: ({ unions }) => Option.some(gapsOf(unions)) },
  );

export const hardwareCutOf = (clipping: ClipPlanes): Option.Option<HardwareCut> => {
  const { unions, intersections } = clipping;
  if (unions.length === NO_ITEMS || unions.length > MOST_HARDWARE_CUTS) {
    return Option.none();
  }
  const [head, tail] = EffArray.splitAt(unions, VEC4_SIZE);
  return Option.some({
    left: { unions: [], intersections },
    clipDistanceNode: rememberedGaps(head),
    clipDistanceTailNode: rememberedGaps(tail),
  });
};
