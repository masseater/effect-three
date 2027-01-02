import { createColor, createMat4, createQuat, createVec3 } from "@effect-three/math/math";
import { MIDPOINT, WHOLE } from "@effect-three/numbers";
import { basicMaterial, lineBasicMaterial } from "@effect-three/shading/materials";
import { createMesh } from "@effect-three/spatial/scene";
import { Predicate } from "effect";

import { HelperLines } from "#/scene-guides/helper-lines.ts";
import { chosenTint, helperGeometry } from "#/scene-guides/parts.ts";
import type { HelperColor, LineHandle } from "#/scene-guides/parts.ts";

import type { WatchedLight } from "./watched-light.ts";

type Tint = ReturnType<typeof chosenTint>;

/** @hime5 effect-three.helpers.rect-area-light.corner */
const CORNER = {
  topRight: { x: 1, y: 1, zz: 0 },
  topLeft: { x: -1, y: 1, zz: 0 },
  downLeft: { x: -1, y: -1, zz: 0 },
  downRight: { x: 1, y: -1, zz: 0 },
} as const;

/** @hime5 effect-three.helpers.rect-area-light.handle */
interface RectAreaLightHelper extends LineHandle {
  readonly light: WatchedLight;
  color: HelperColor | undefined;
}

const glowOf = (color: HelperColor | undefined, light: WatchedLight): Tint => {
  const tint = chosenTint(color, light);
  if (Predicate.isNotUndefined(color)) {
    return tint;
  }
  const { intensity } = light;
  const red = tint.red * intensity;
  const green = tint.green * intensity;
  const blue = tint.blue * intensity;
  const peak = Math.max(red, green, blue, WHOLE);
  return createColor()
    .setRGB(red / peak, green / peak, blue / peak)
    .toImmutable();
};

class RectAreaLightHelperImpl extends HelperLines implements RectAreaLightHelper {
  public readonly light: WatchedLight;
  public color: HelperColor | undefined;
  readonly #sheet = createMesh(
    helperGeometry([
      CORNER.topRight,
      CORNER.topLeft,
      CORNER.downLeft,
      CORNER.topRight,
      CORNER.downLeft,
      CORNER.downRight,
    ]),
  );

  public constructor(light: WatchedLight, color: HelperColor | undefined) {
    const { downLeft, downRight, topLeft, topRight } = CORNER;
    super(
      "line",
      helperGeometry([topRight, topLeft, downLeft, downRight, topRight]),
      lineBasicMaterial({ fog: false }),
    );
    this.light = light;
    this.color = color;
    this.add(this.#sheet);
  }

  public override updateMatrixWorld(): void {
    const color = glowOf(this.color, this.light);
    const { height, matrixWorld, width } = this.light;
    this.scale.set(MIDPOINT * width, MIDPOINT * height, WHOLE);
    this.material = lineBasicMaterial({ fog: false, color });
    this.#sheet.material = basicMaterial({ side: "back", fog: false, color });
    const place = createVec3().setFromMatrixPosition(matrixWorld);
    const turn = createQuat().setFromRotationMatrix(createMat4().extractRotation(matrixWorld));
    this.matrixWorld.compose(place, turn, this.scale);
    this.#sheet.matrixWorld.copy(this.matrixWorld);
  }

  public override dispose(): void {
    super.dispose();
    this.#sheet.geometry.dispose();
  }
}

export const createRectAreaLightHelper = (
  light: WatchedLight,
  color?: HelperColor,
): RectAreaLightHelper => new RectAreaLightHelperImpl(light, color);
