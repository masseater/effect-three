import { lineClass } from "@effect-three/spatial/scene";

import type { HelperGeometry, HelperMaterial } from "./parts.ts";

export class HelperLines extends lineClass() {
  public constructor(
    kind: "line" | "line-segments",
    geometry: HelperGeometry,
    material: HelperMaterial,
  ) {
    super({ kind, geometry, material, options: {} });
  }

  public override dispose(): void {
    super.dispose();
    this.geometry.dispose();
  }
}
