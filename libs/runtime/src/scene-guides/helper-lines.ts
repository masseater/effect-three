import { lineClass } from "@effect-three/spatial/scene";

import type { HelperGeometry, HelperMaterial, LineHandle } from "./parts.ts";

export class HelperLines extends lineClass() {
  public constructor(
    kind: Extract<LineHandle["kind"], `line${string}`>,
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
