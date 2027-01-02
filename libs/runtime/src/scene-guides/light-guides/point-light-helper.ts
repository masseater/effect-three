import { WHOLE } from "@effect-three/numbers";
import { basicMaterial } from "@effect-three/shading/materials";
import { sphereGeometry } from "@effect-three/spatial/geometry";
import { meshClass } from "@effect-three/spatial/scene";
import type { createMesh } from "@effect-three/spatial/scene";

import { chosenTint } from "#/scene-guides/parts.ts";
import type { HelperColor } from "#/scene-guides/parts.ts";

import type { WatchedLight } from "./watched-light.ts";

/** @hime5 effect-three.helpers.point-light.options */
interface PointOptions {
  readonly sphereSize?: number;
  readonly color?: HelperColor;
}

type MeshHandle = ReturnType<typeof createMesh>;

/** @hime5 effect-three.helpers.point-light.handle */
interface PointLightHelper extends MeshHandle {
  readonly light: WatchedLight;
  color: HelperColor | undefined;
  readonly update: () => void;
}

class PointLightHelperImpl extends meshClass() implements PointLightHelper {
  public readonly light: WatchedLight;
  public color: HelperColor | undefined;

  public constructor(light: WatchedLight, { sphereSize = WHOLE, color }: PointOptions) {
    super({
      kind: "mesh",
      geometry: sphereGeometry({ radius: sphereSize, widthSegments: 4, heightSegments: 2 }),
      material: "",
      options: { matrixAutoUpdate: false },
    });
    this.light = light;
    this.color = color;
    this.matrix = light.matrixWorld;
    this.update();
  }

  public update(): void {
    this.matrixWorldNeedsUpdate = true;
    this.light.updateWorldMatrix(true, false);
    this.material = basicMaterial({
      wireframe: true,
      fog: false,
      toneMapped: false,
      color: chosenTint(this.color, this.light),
    });
  }

  public override dispose(): void {
    super.dispose();
    this.geometry.dispose();
  }
}

export const createPointLightHelper = (
  light: WatchedLight,
  options: PointOptions = {},
): PointLightHelper => new PointLightHelperImpl(light, options);
