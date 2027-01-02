import { createVec3, vec3 } from "@effect-three/math/math";
import { NOTHING, WHOLE } from "@effect-three/numbers";
import { createLine, objectClass } from "@effect-three/spatial/scene";

import { chosenTint, helperGeometry, plainLine } from "#/scene-guides/parts.ts";
import type { HelperColor, HelperGeometry, LineHandle, NodeHandle } from "#/scene-guides/parts.ts";

import type { WatchedLight } from "./watched-light.ts";

/** @hime5 effect-three.helpers.directional-light.options */
interface DirectionalOptions {
  readonly size?: number;
  readonly color?: HelperColor;
}

const squareOutline = (size: number): HelperGeometry => {
  const first = vec3(-size, size, NOTHING);
  return helperGeometry([
    first,
    vec3(size, size, NOTHING),
    vec3(size, -size, NOTHING),
    vec3(-size, -size, NOTHING),
    first,
  ]);
};

/** @hime5 effect-three.helpers.directional-light.handle */
interface DirectionalLightHelper extends NodeHandle {
  readonly light: WatchedLight;
  color: HelperColor | undefined;
  readonly lightPlane: LineHandle;
  readonly targetLine: LineHandle;
  readonly update: () => void;
}

class DirectionalLightHelperImpl extends objectClass() implements DirectionalLightHelper {
  public readonly light: WatchedLight;
  public color: HelperColor | undefined;
  public readonly lightPlane: ReturnType<typeof createLine>;
  public readonly targetLine = createLine(helperGeometry([vec3(), vec3(NOTHING, NOTHING, WHOLE)]));

  public constructor(light: WatchedLight, { size = WHOLE, color }: DirectionalOptions) {
    super("object", { matrixAutoUpdate: false });
    this.light = light;
    this.matrix = light.matrixWorld;
    this.color = color;
    this.lightPlane = createLine(squareOutline(size));
    this.add(this.lightPlane, this.targetLine);
    this.update();
  }

  #paint(): void {
    const material = plainLine({ fog: false, color: chosenTint(this.color, this.light) });
    this.lightPlane.material = material;
    this.targetLine.material = material;
  }

  public update(): void {
    this.matrixWorldNeedsUpdate = true;
    this.light.updateWorldMatrix(true, false);
    this.light.target.updateWorldMatrix(true, false);
    const from = createVec3().setFromMatrixPosition(this.light.matrixWorld);
    const aim = createVec3().setFromMatrixPosition(this.light.target.matrixWorld);
    this.#paint();
    this.lightPlane.lookAt(aim);
    this.targetLine.lookAt(aim);
    this.targetLine.scale.zz = aim.distanceTo(from);
  }

  public override dispose(): void {
    super.dispose();
    this.lightPlane.geometry.dispose();
    this.targetLine.geometry.dispose();
  }
}

export const createDirectionalLightHelper = (
  light: WatchedLight,
  options: DirectionalOptions = {},
): DirectionalLightHelper => new DirectionalLightHelperImpl(light, options);
