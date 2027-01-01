import { EIGHT, HALF, ONE, SIX, ZERO } from "@effect-three/core/numbers";
import { mat4Identity, vec2 } from "@effect-three/math/math";
import { tslUniform } from "@effect-three/tsl/tsl";
import { Option } from "effect";

import { createDataTextureHandle, createDepthTexture } from "#/textures/index.ts";
import type { ShadowConfig } from "#/types.ts";

type UniformOf<TVal> = ReturnType<typeof tslUniform<TVal>>;

/** @hime5 effect-three.lights.shadow-map.shape */
export type ShadowMapShape = "flat" | "cube";

/** @hime5 effect-three.lights.shadow-map.layers */
const LAYERS: Readonly<Record<ShadowMapShape, number>> = { flat: ONE, cube: SIX };

type UvShift = Pick<ReturnType<typeof createDepthTexture>, "offset" | "repeat" | "center">;

type FixedTexture<THandle> = Readonly<
  Omit<THandle, keyof UvShift> & Record<keyof UvShift, ReturnType<typeof vec2>>
>;

/** @hime5 effect-three.lights.shadow-map.handle */
export interface ShadowMap {
  readonly shape: ShadowMapShape;
  readonly depthTexture: FixedTexture<ReturnType<typeof createDepthTexture>>;
  readonly moments: FixedTexture<ReturnType<typeof createDataTextureHandle>>;
  readonly matrix: UniformOf<ReturnType<typeof mat4Identity>>;
  readonly mapSize: UniformOf<ReturnType<typeof vec2>>;
  readonly bias: UniformOf<number>;
  readonly normalBias: UniformOf<number>;
  readonly radius: UniformOf<number>;
  readonly intensity: UniformOf<number>;
  readonly blurSamples: UniformOf<number>;
  readonly near: UniformOf<number>;
  readonly far: UniformOf<number>;
}

/** @hime5 effect-three.lights.shadow-map.serial */
const SERIAL = { next: ZERO };

export const createShadowMap = (owner: string, shape: ShadowMapShape = "flat"): ShadowMap => {
  SERIAL.next += ONE;
  const id = `${owner}-shadow-${String(SERIAL.next)}`;
  return {
    shape,
    depthTexture: createDepthTexture({ id, depth: LAYERS[shape] }),
    moments: createDataTextureHandle({
      id: `${id}-moments`,
      format: "rg16float",
      minFilter: "linear",
      magFilter: "linear",
    }),
    matrix: tslUniform(mat4Identity(), "mat4"),
    mapSize: tslUniform(vec2(ONE, ONE), "vec2"),
    bias: tslUniform(ZERO, "float"),
    normalBias: tslUniform(ZERO, "float"),
    radius: tslUniform(ONE, "float"),
    intensity: tslUniform(ONE, "float"),
    blurSamples: tslUniform(EIGHT, "float"),
    near: tslUniform(HALF, "float"),
    far: tslUniform(ONE, "float"),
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

const samplingFor = (
  shape: ShadowMapShape,
  filter: ShadowConfig["filter"],
): (typeof SAMPLING)[keyof typeof SAMPLING] => {
  if (shape === "cube" && filter === "vsm") {
    return SAMPLING.basic;
  }
  return SAMPLING[filter];
};

const syncDepthTexture = (
  { shape, depthTexture }: Pick<ShadowMap, "shape" | "depthTexture">,
  config: Pick<ShadowConfig, "filter" | "mapSize" | "depthFormat">,
): void => {
  const { width, height } = config.mapSize;
  const sampling = samplingFor(shape, config.filter);
  Object.assign(depthTexture, { ...sampling, format: config.depthFormat });
  if (depthTexture.width !== width || depthTexture.height !== height) {
    depthTexture.setSize(width, height);
  }
};

export const syncShadowMap = (map: ShadowMap, config: ShadowConfig): void => {
  syncDepthTexture(map, config);
  if (map.moments.width !== config.mapSize.width || map.moments.height !== config.mapSize.height) {
    map.moments.setSize(config.mapSize.width, config.mapSize.height);
  }
  map.mapSize.value = vec2(config.mapSize.width, config.mapSize.height);
  map.bias.value = config.bias;
  map.normalBias.value = config.normalBias;
  map.radius.value = config.radius;
  map.intensity.value = config.intensity;
  map.blurSamples.value = config.blurSamples;
};
