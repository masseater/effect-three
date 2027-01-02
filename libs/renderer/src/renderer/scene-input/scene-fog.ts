import { NOTHING, WHOLE } from "@effect-three/numbers";
import { tslDensityFogFactor, tslFog, tslRangeFogFactor, tslUniform } from "@effect-three/tsl/tsl";
import { Option, Predicate } from "effect";

import type { FogDescriptor, TslHookInput } from "#/renderer/contract.ts";

/** @hime5 effect-three.renderer.scene-fog.rgb */
type Rgb = readonly [number, number, number];

const isFogDescriptor = Predicate.compose(
  Predicate.isObject,
  (value): value is FogDescriptor & typeof value =>
    "density" in value && "near" in value && "color" in value,
);

/** @hime5 effect-three.renderer.scene-fog.live */
export interface LiveFog {
  readonly nodeOf: (descriptor: FogDescriptor) => TslHookInput;
}

export const createLiveFog = (): LiveFog => {
  const color = tslUniform<Rgb>([WHOLE, WHOLE, WHOLE], "vec3", "uFogColor");
  const near = tslUniform<number>(NOTHING, "float", "uFogNear");
  const far = tslUniform<number>(WHOLE, "float", "uFogFar");
  const density = tslUniform<number>(NOTHING, "float", "uFogDensity");
  const nodes: Readonly<Record<FogDescriptor["kind"], TslHookInput>> = {
    linear: tslFog(color, tslRangeFogFactor(near, far)),
    exp2: tslFog(color, tslDensityFogFactor(density)),
  };
  return {
    nodeOf: (descriptor): TslHookInput => {
      const { red, green, blue } = descriptor.color;
      color.value = [red, green, blue];
      near.value = descriptor.near;
      far.value = descriptor.far;
      density.value = descriptor.density;
      return nodes[descriptor.kind];
    },
  };
};

export const readSceneFog = (
  scene: object,
  explicit?: FogDescriptor,
): Option.Option<FogDescriptor> => {
  if (Predicate.isNotUndefined(explicit)) {
    return Option.some(explicit);
  }
  if ("fog" in scene && Option.isOption(scene.fog)) {
    return scene.fog.pipe(Option.filter(isFogDescriptor));
  }
  return Option.none();
};
