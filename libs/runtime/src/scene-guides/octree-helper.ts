import type { createOctree } from "@effect-three/math/math";
import { Array as EffArray } from "effect";

import { BOX_COLOR, boxEdgeEnds } from "./box-lines.ts";
import { HelperLines } from "./helper-lines.ts";
import { helperGeometry, plainLine, tintOf } from "./parts.ts";
import type { HelperColor, LineHandle, Point } from "./parts.ts";

type WatchedOctree = Pick<ReturnType<typeof createOctree>, "branches">;

/** @hime5 effect-three.helpers.octree.handle */
interface OctreeHelper extends LineHandle {
  octree: WatchedOctree;
  readonly update: () => void;
}

const branchEnds = ({ branches }: WatchedOctree): readonly Point[] =>
  EffArray.flatMap((branch: WatchedOctree["branches"][number]) =>
    EffArray.appendAll(boxEdgeEnds(branch.box), branchEnds(branch)),
  )(branches);

class OctreeHelperImpl extends HelperLines implements OctreeHelper {
  public octree: WatchedOctree;

  public constructor(octree: WatchedOctree, color: HelperColor) {
    super("line-segments", helperGeometry([]), plainLine({ color: tintOf(color) }));
    this.octree = octree;
    this.update();
  }

  public update(): void {
    this.geometry.dispose();
    this.geometry = helperGeometry(branchEnds(this.octree));
  }
}

export const createOctreeHelper = (
  octree: WatchedOctree,
  color: HelperColor = BOX_COLOR,
): OctreeHelper => new OctreeHelperImpl(octree, color);
