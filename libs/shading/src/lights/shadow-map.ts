import { ONE, ZERO } from "@effect-three/core/numbers";
import { mat4Identity, vec2 } from "@effect-three/math/math";
import { tslUniform } from "@effect-three/tsl/tsl";
import { Option } from "effect";

import { createDepthTexture } from "#/textures/index.ts";
import type { ShadowConfig } from "#/types.ts";

type UniformOf<TVal> = ReturnType<typeof tslUniform<TVal>>;

/** @hime5 effect-three.lights.shadow-map.handle */
export interface ShadowMap {
  readonly depthTexture: Readonly<ReturnType<typeof createDepthTexture>>;
  readonly matrix: UniformOf<ReturnType<typeof mat4Identity>>;
  readonly mapSize: UniformOf<ReturnType<typeof vec2>>;
  readonly bias: UniformOf<number>;
  readonly normalBias: UniformOf<number>;
  readonly radius: UniformOf<number>;
  readonly intensity: UniformOf<number>;
}

/** @hime5 effect-three.lights.shadow-map.serial */
const SERIAL = { next: ZERO };

export const createShadowMap = (owner: string): ShadowMap => {
  SERIAL.next += ONE;
  return {
    depthTexture: createDepthTexture({ id: `${owner}-shadow-${String(SERIAL.next)}` }),
    matrix: tslUniform(mat4Identity(), "mat4"),
    mapSize: tslUniform(vec2(ONE, ONE), "vec2"),
    bias: tslUniform(ZERO, "float"),
    normalBias: tslUniform(ZERO, "float"),
    radius: tslUniform(ONE, "float"),
    intensity: tslUniform(ONE, "float"),
  };
};

/** @hime5 effect-three.lights.shadow-map.sampling */
const SAMPLING = {
  basic: { minFilter: "nearest", magFilter: "nearest", compareFunction: "less-equal" },
  pcf: { minFilter: "linear", magFilter: "linear", compareFunction: "less-equal" },
  vsm: {
    minFilter: "nearest",
    magFilter: "nearest",
    compareFunction: Option.getOrUndefined(Option.none<"less-equal">()),
  },
} as const;

const syncDepthTexture = (
  depthTexture: ShadowMap["depthTexture"],
  config: Pick<ShadowConfig, "filter" | "mapSize" | "depthFormat">,
): void => {
  const { width, height } = config.mapSize;
  const sampling = SAMPLING[config.filter];
  Object.assign(depthTexture, { ...sampling, format: config.depthFormat });
  if (depthTexture.width !== width || depthTexture.height !== height) {
    depthTexture.setSize(width, height);
  }
};

export const syncShadowMap = (map: ShadowMap, config: ShadowConfig): void => {
  syncDepthTexture(map.depthTexture, config);
  map.mapSize.value = vec2(config.mapSize.width, config.mapSize.height);
  map.bias.value = config.bias;
  map.normalBias.value = config.normalBias;
  map.radius.value = config.radius;
  map.intensity.value = config.intensity;
};
