import { createVec3, vec3 } from "@effect-three/math/math";
import { NOTHING, STEP, TWICE, WHOLE } from "@effect-three/numbers";
import { createLineSegments, objectClass } from "@effect-three/spatial/scene";
import { Array as EffArray, Option } from "effect";

import { chosenTint, helperGeometry, plainLine } from "#/scene-guides/parts.ts";
import type { HelperColor, LineHandle, NodeHandle, Point } from "#/scene-guides/parts.ts";

import type { WatchedLight } from "./watched-light.ts";

/** @hime5 effect-three.helpers.spot-light.cone */
const CONE = { sides: 32, endless: 1000 } as const;

/** @hime5 effect-three.helpers.spot-light.spokes */
const SPOKES = [
  { x: 0, y: 0, zz: 1 },
  { x: 1, y: 0, zz: 1 },
  { x: -1, y: 0, zz: 1 },
  { x: 0, y: 1, zz: 1 },
  { x: 0, y: -1, zz: 1 },
];

/** @hime5 effect-three.helpers.spot-light.options */
interface SpotOptions {
  readonly color?: HelperColor;
}

const rimPoint = (step: number): Point => {
  const angle = (step / CONE.sides) * Math.PI * TWICE;
  return vec3(Math.cos(angle), Math.sin(angle), WHOLE);
};

const conePoints = (): readonly Point[] => [
  ...EffArray.flatMap((end: Point) => [vec3(), end])(SPOKES),
  ...EffArray.flatten(
    Array.from({ length: CONE.sides }, (_side, step) => [rimPoint(step), rimPoint(step + STEP)]),
  ),
];

/** @hime5 effect-three.helpers.spot-light.handle */
interface SpotLightHelper extends NodeHandle {
  readonly light: WatchedLight;
  color: HelperColor | undefined;
  readonly cone: LineHandle;
  readonly update: () => void;
}

class SpotLightHelperImpl extends objectClass() implements SpotLightHelper {
  public readonly light: WatchedLight;
  public color: HelperColor | undefined;
  public readonly cone = createLineSegments(helperGeometry(conePoints()));

  public constructor(light: WatchedLight, color: HelperColor | undefined) {
    super("object", { matrixAutoUpdate: false });
    this.light = light;
    this.color = color;
    this.add(this.cone);
    this.update();
  }

  #followLight(): void {
    this.light.updateWorldMatrix(true, false);
    this.light.target.updateWorldMatrix(true, false);
    this.matrix.copy(this.light.matrixWorld);
    const parent = this.getParent();
    if (Option.isSome(parent)) {
      parent.value.updateWorldMatrix(true);
      const intoParent = this.matrix.clone().copy(parent.value.matrixWorld).invert();
      this.matrix.premultiply(intoParent);
    }
    this.matrixWorldNeedsUpdate = true;
  }

  public update(): void {
    this.#followLight();
    let { distance } = this.light;
    if (distance === NOTHING) {
      distance = CONE.endless;
    }
    const width = distance * Math.tan(this.light.angle);
    this.cone.scale.set(width, width, distance);
    this.cone.lookAt(createVec3().setFromMatrixPosition(this.light.target.matrixWorld));
    this.cone.material = plainLine({ fog: false, color: chosenTint(this.color, this.light) });
  }

  public override dispose(): void {
    super.dispose();
    this.cone.geometry.dispose();
  }
}

export const createSpotLightHelper = (
  light: WatchedLight,
  { color }: SpotOptions = {},
): SpotLightHelper => new SpotLightHelperImpl(light, color);
