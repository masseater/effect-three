import { TWO } from "@effect-three/core/numbers";
import { createVec3, vec3 } from "@effect-three/math/math";
import type { createObject3D } from "@effect-three/spatial/scene";
import { Array as EffArray, Option } from "effect";

import { HelperLines } from "./helper-lines.ts";
import {
  colorRows,
  helperGeometry,
  paintGeometry,
  plainLine,
  pointRows,
  tintOf,
  writeRows,
} from "./parts.ts";
import type { HelperColor, LineHandle, Point } from "./parts.ts";

type SkeletonRoot = ReturnType<typeof createObject3D>;

type TreeNode = SkeletonRoot["children"][number];

/** @hime5 effect-three.helpers.skeleton.link */
interface BoneLink {
  readonly bone: TreeNode;
  readonly parent: TreeNode;
}

/** @hime5 effect-three.helpers.skeleton.link-colors */
interface LinkColors {
  readonly bone: HelperColor;
  readonly parent: HelperColor;
}

/** @hime5 effect-three.helpers.skeleton.colors */
const LINK_COLORS: LinkColors = { bone: "#0000ff", parent: "#00ff00" };

const boneList = (root: Readonly<Pick<SkeletonRoot, "traverse">>): readonly TreeNode[] => {
  const bones: TreeNode[] = [];
  root.traverse((node) => {
    if (node.isBone) {
      bones.push(node);
    }
  });
  return bones;
};

const boneLinks = (bones: readonly TreeNode[]): readonly BoneLink[] =>
  EffArray.flatMap((bone: TreeNode) =>
    bone.getParent().pipe(
      Option.filter(({ isBone }) => isBone),
      Option.match({ onNone: () => [], onSome: (parent) => [{ bone, parent }] }),
    ),
  )(bones);

/** @hime5 effect-three.helpers.skeleton.handle */
interface SkeletonHelper extends LineHandle {
  readonly root: SkeletonRoot;
  readonly bones: readonly TreeNode[];
  readonly setColors: (colors: LinkColors) => SkeletonHelper;
}

class SkeletonHelperImpl extends HelperLines implements SkeletonHelper {
  public readonly root: SkeletonRoot;
  public readonly bones: readonly TreeNode[];

  public constructor(root: SkeletonRoot, colors: LinkColors) {
    const bones = boneList(root);
    const ends = Array.from({ length: boneLinks(bones).length * TWO }, () => vec3());
    const geometry = helperGeometry(ends);
    paintGeometry(geometry, EffArray.map(() => tintOf(LINK_COLORS.bone))(ends));
    super(
      "line-segments",
      geometry,
      plainLine({ vertexColors: true, depthTest: false, depthWrite: false, transparent: true }),
    );
    this.root = root;
    this.bones = bones;
    this.matrix = root.matrixWorld;
    this.matrixAutoUpdate = false;
    this.setColors(colors);
  }

  #writeLinks(): void {
    const intoRoot = this.root.matrixWorld.clone().invert();
    const placeOf = ({ matrixWorld }: TreeNode): Point =>
      createVec3().setFromMatrixPosition(intoRoot.clone().multiply(matrixWorld));
    const ends = EffArray.flatMap(({ bone, parent }: BoneLink) => [placeOf(bone), placeOf(parent)])(
      boneLinks(this.bones),
    );
    writeRows(this.geometry, "position", pointRows(ends));
  }

  public override updateMatrixWorld(force = false): void {
    this.#writeLinks();
    super.updateMatrixWorld(force);
  }

  public setColors(colors: LinkColors): this {
    const pair = [tintOf(colors.bone), tintOf(colors.parent)];
    const ends = EffArray.flatMap(() => pair)(boneLinks(this.bones));
    writeRows(this.geometry, "color", colorRows(ends));
    return this;
  }
}

export const createSkeletonHelper = (
  root: SkeletonRoot,
  colors: LinkColors = LINK_COLORS,
): SkeletonHelper => new SkeletonHelperImpl(root, colors);
