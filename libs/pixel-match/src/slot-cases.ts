import { HALF, QUARTER } from "@effect-three/core/numbers";
import { createMeshStandardNodeMaterial } from "@effect-three/shading/materials";
import { tslFn, tslPow2, tslVec3 } from "@effect-three/tsl/tsl";
import { Fn, pow2, vec3 } from "three/tsl";
import { MeshStandardNodeMaterial } from "three/webgpu";

import { PORT, UPSTREAM } from "./node-case.ts";
import type { SurfaceCase } from "./scenes.ts";
import { SUN } from "./surface-cases.ts";

const makeUpstreamTint = Fn(() => {
  const tint = vec3(UPSTREAM.unit).toVar();
  tint.mulAssign(HALF);
  tint.addAssign(QUARTER);
  const squared = pow2(tint.add(HALF));
  return pow2(squared);
});

const makePortTint = tslFn(() => {
  const tint = tslVec3(PORT.unit).toVar();
  tint.mulAssign(HALF);
  tint.addAssign(QUARTER);
  const squared = tslPow2(tint.add(HALF));
  return tslVec3(tslPow2(squared));
});

/** @hime5 effect-three.pixel-match.slot-cases */
export const SLOT_CASES: readonly SurfaceCase[] = [
  {
    name: "one node in two slots",
    upstream: (): MeshStandardNodeMaterial => {
      const tint = makeUpstreamTint();
      const material = new MeshStandardNodeMaterial();
      material.colorNode = tint;
      material.emissiveNode = tint;
      return material;
    },
    port: (id): ReturnType<SurfaceCase["port"]> => {
      const tint = makePortTint();
      return createMeshStandardNodeMaterial({
        id,
        colorNode: tint,
        emissiveNode: tint,
      }).toDescriptor();
    },
    lights: [SUN],
  },
];
