import type { plane } from "@effect-three/math/math";
import { MIDPOINT, NOTHING, WHOLE } from "@effect-three/numbers";
import { basicMaterial } from "@effect-three/shading/materials";
import { createMesh } from "@effect-three/spatial/scene";

import { BOX_COLOR } from "./box-lines.ts";
import { HelperLines } from "./helper-lines.ts";
import { helperGeometry, plainLine, tintOf } from "./parts.ts";
import type { HelperColor, LineHandle } from "./parts.ts";

type WatchedPlane = ReturnType<typeof plane>;

/** @hime5 effect-three.helpers.plane.opacity */
const SHEET_OPACITY = 0.2;

/** @hime5 effect-three.helpers.plane.outline */
const OUTLINE = [
  { x: 1, y: -1, zz: 0 },
  { x: -1, y: 1, zz: 0 },
  { x: -1, y: -1, zz: 0 },
  { x: 1, y: 1, zz: 0 },
  { x: -1, y: 1, zz: 0 },
  { x: -1, y: -1, zz: 0 },
  { x: 1, y: -1, zz: 0 },
  { x: 1, y: 1, zz: 0 },
];

/** @hime5 effect-three.helpers.plane.sheet */
const SHEET = [
  { x: 1, y: 1, zz: 0 },
  { x: -1, y: 1, zz: 0 },
  { x: -1, y: -1, zz: 0 },
  { x: 1, y: 1, zz: 0 },
  { x: -1, y: -1, zz: 0 },
  { x: 1, y: -1, zz: 0 },
];

/** @hime5 effect-three.helpers.plane.handle */
interface PlaneHelper extends LineHandle {
  plane: WatchedPlane;
  size: number;
}

class PlaneHelperImpl extends HelperLines implements PlaneHelper {
  public plane: WatchedPlane;
  public size: number;
  readonly #sheet = createMesh(helperGeometry(SHEET));

  public constructor(plane: WatchedPlane, size: number, color: HelperColor) {
    const tint = tintOf(color);
    super("line", helperGeometry(OUTLINE), plainLine({ color: tint }));
    this.plane = plane;
    this.size = size;
    this.#sheet.material = basicMaterial({
      color: tint,
      opacity: SHEET_OPACITY,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    this.add(this.#sheet);
  }

  public override updateMatrixWorld(force = false): void {
    this.position.set(NOTHING, NOTHING, NOTHING);
    this.scale.set(MIDPOINT * this.size, MIDPOINT * this.size, WHOLE);
    this.lookAt(this.plane.normal);
    this.translateZ(-this.plane.constant);
    super.updateMatrixWorld(force);
  }

  public override dispose(): void {
    super.dispose();
    this.#sheet.geometry.dispose();
  }
}

export const createPlaneHelper = (
  plane: WatchedPlane,
  size = WHOLE,
  color: HelperColor = BOX_COLOR,
): PlaneHelper => new PlaneHelperImpl(plane, size, color);
