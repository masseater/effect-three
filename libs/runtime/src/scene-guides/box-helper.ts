import { boundingBoxOfObject } from "@effect-three/spatial/scene";

import { BOX_COLOR, boxCorners, boxLineGeometry } from "./box-lines.ts";
import { HelperLines } from "./helper-lines.ts";
import { plainLine, pointRows, tintOf, writeRows } from "./parts.ts";
import type { HelperColor, LineHandle } from "./parts.ts";

type Watched = Parameters<typeof boundingBoxOfObject>[0];

type CopySource = Parameters<HelperLines["copy"]>[0];

/** @hime5 effect-three.helpers.box.flat */
const FLAT_BOX = { min: { x: 0, y: 0, zz: 0 }, max: { x: 0, y: 0, zz: 0 } };

/** @hime5 effect-three.helpers.box.handle */
interface BoxHelper extends LineHandle {
  object: Watched;
  readonly update: () => void;
  readonly setFromObject: (object: Watched) => BoxHelper;
}

class BoxHelperImpl extends HelperLines implements BoxHelper {
  public object: Watched;

  public constructor(object: Watched, color: HelperColor) {
    super("line-segments", boxLineGeometry(FLAT_BOX), plainLine({ color: tintOf(color) }));
    this.matrixAutoUpdate = false;
    this.object = object;
    this.update();
  }

  public update(): void {
    const box = boundingBoxOfObject(this.object);
    if (box.isEmpty()) {
      return;
    }
    writeRows(this.geometry, "position", pointRows(boxCorners(box)));
    this.geometry.computeBoundingSphere();
  }

  public setFromObject(object: Watched): this {
    this.object = object;
    this.update();
    return this;
  }

  public override copy(source: CopySource, recursive = true): this {
    super.copy(source, recursive);
    if (source instanceof BoxHelperImpl) {
      this.object = source.object;
    }
    return this;
  }
}

export const createBoxHelper = (object: Watched, color: HelperColor = BOX_COLOR): BoxHelper =>
  new BoxHelperImpl(object, color);
