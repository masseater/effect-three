import { distanceMaterial } from "@effect-three/shading/materials";
import { ShaderLib, ShaderMaterial, UniformsUtils, Vector3 } from "three";

import type { SurfaceCase } from "#/scenes.ts";

/** @hime5 effect-three.pixel-match.distance-cases.reach */
const REACH = {
  nearDistance: 1.2,
  farDistance: 3.4,
  referencePosition: { x: 1.4, y: 0.6, zz: 1.1 },
} as const;

const makeUpstream = (): ShaderMaterial => {
  const { uniforms, vertexShader, fragmentShader } = ShaderLib.distance;
  const { referencePosition: from, nearDistance, farDistance } = REACH;
  const reach = {
    referencePosition: { value: new Vector3(from.x, from.y, from.zz) },
    nearDistance: { value: nearDistance },
    farDistance: { value: farDistance },
  };
  return new ShaderMaterial({
    uniforms: UniformsUtils.merge([uniforms, reach]),
    vertexShader,
    fragmentShader,
  });
};

/** @hime5 effect-three.pixel-match.distance-cases.distances */
export const DISTANCE_CASES: readonly SurfaceCase[] = [
  {
    name: "distance from a point",
    upstream: makeUpstream,
    port: (id) => distanceMaterial({ id, ...REACH }),
    lights: [],
    isClassic: true,
  },
];
