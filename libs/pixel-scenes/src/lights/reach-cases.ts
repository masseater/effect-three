import { NOTHING } from "@effect-three/numbers";
import { createCustomPointLight } from "@effect-three/shading/lights";
import { physicalMaterial, standardMaterial } from "@effect-three/shading/materials";
import { tslUniform } from "@effect-three/tsl/tsl";
import { If, dot } from "three/tsl";
import { MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, PointLightNode } from "three/webgpu";
import type { NodeBuilder } from "three/webgpu";

import { SUN, ambient } from "#/materials/index.ts";
import { asVec3 } from "#/node-case.ts";
import type { LightPair, SurfaceCase } from "#/scenes.ts";

import { FlashLight } from "./flash-light.ts";

/** @hime5 effect-three.pixel-match.reach-values */
const FLASH = {
  intensity: 12,
  decay: 2,
  distance: 6,
  reachSquared: 3.2,
  position: { x: 1, y: 1.4, zz: 1.6 },
  ambient: 0.2,
} as const;

class FlashLightNode extends PointLightNode {
  public override setup(builder: NodeBuilder): undefined {
    const { light } = this;
    if (!(light instanceof FlashLight)) {
      return;
    }
    const away = asVec3(this.getLightVector(builder));
    If(light.reach.greaterThan(NOTHING), () => {
      If(dot(away, away).lessThan(light.reach), () => {
        super.setup(builder);
      });
    });
  }
}

FlashLight.registerNode(FlashLightNode);

export const flash = (reachSquared: number): LightPair => ({
  upstream: (): FlashLight => {
    const light = new FlashLight("white", FLASH.intensity, FLASH.distance, FLASH.decay);
    const { x: px, y: py, zz } = FLASH.position;
    light.position.set(px, py, zz);
    light.reach.value = reachSquared;
    return light;
  },
  port: (): ReturnType<typeof createCustomPointLight> =>
    createCustomPointLight({
      ...FLASH,
      rangeNode: tslUniform<number>(reachSquared, "float", "uFlashReach"),
    }),
});

/** @hime5 effect-three.pixel-match.reach-cases */
export const REACH_CASES: readonly SurfaceCase[] = [
  {
    name: "lamp cut off at its reach",
    upstream: () => new MeshStandardNodeMaterial({ roughness: 0.4 }),
    port: (id) => standardMaterial({ id, roughness: 0.4 }),
    lights: [flash(FLASH.reachSquared), ambient(FLASH.ambient)],
  },
  {
    name: "unlit lamp beside the sun",
    upstream: () => new MeshPhysicalNodeMaterial({ roughness: 0.3, clearcoat: 1 }),
    port: (id) => physicalMaterial({ id, roughness: 0.3, clearcoat: 1 }),
    lights: [flash(NOTHING), SUN],
  },
];
