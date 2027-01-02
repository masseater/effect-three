import { HALF, NEG_ONE, ONE } from "@effect-three/core/numbers";
import { vec3 } from "@effect-three/math/math";
import type { createBox3 } from "@effect-three/math/math";

import { BOX_COLOR, boxLineGeometry } from "./box-lines.ts";
import { HelperLines } from "./helper-lines.ts";
import { plainLine, tintOf } from "./parts.ts";
import type { HelperColor, LineHandle } from "./parts.ts";

type WatchedBox = Readonly<
  Pick<ReturnType<typeof createBox3>, "getCenter" | "getSize" | "isEmpty">
>;

/** @hime5 effect-three.helpers.box3.unit */
const UNIT_BOX = { min: vec3(NEG_ONE, NEG_ONE, NEG_ONE), max: vec3(ONE, ONE, ONE) };

/** @hime5 effect-three.helpers.box3.handle */
interface Box3Helper extends LineHandle {
  box: WatchedBox;
}

class Box3HelperImpl extends HelperLines implements Box3Helper {
  public box: WatchedBox;

  public constructor(box: WatchedBox, color: HelperColor) {
    super("line-segments", boxLineGeometry(UNIT_BOX), plainLine({ color: tintOf(color) }));
    this.box = box;
  }

  public override updateMatrixWorld(force = false): void {
    if (this.box.isEmpty()) {
      return;
    }
    this.box.getCenter(this.position);
    this.box.getSize(this.scale);
    this.scale.multiplyScalar(HALF);
    super.updateMatrixWorld(force);
  }
}

export const createBox3Helper = (box: WatchedBox, color: HelperColor = BOX_COLOR): Box3Helper =>
  new Box3HelperImpl(box, color);
