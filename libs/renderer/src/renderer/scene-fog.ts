import { ONE, ZERO } from "@effect-three/core/numbers";
import { tslDensityFogFactor, tslFog, tslRangeFogFactor, tslUniform } from "@effect-three/tsl/tsl";
import { Option, Predicate } from "effect";

import type { FogDescriptor, TslHookInput } from "#/types.ts";

/** @hime5 effect-three.renderer.scene-fog.rgb */
type Rgb = readonly [number, number, number];

/** @hime5 effect-three.renderer.scene-fog.uniforms */
const UNIFORMS = {
  color: tslUniform<Rgb>([ONE, ONE, ONE], "vec3", "uFogColor"),
  near: tslUniform<number>(ZERO, "float", "uFogNear"),
  far: tslUniform<number>(ONE, "float", "uFogFar"),
  density: tslUniform<number>(ZERO, "float", "uFogDensity"),
};

/** @hime5 effect-three.renderer.scene-fog.nodes */
const FOG_NODES: Readonly<Record<FogDescriptor["kind"], TslHookInput>> = {
  linear: tslFog(UNIFORMS.color, tslRangeFogFactor(UNIFORMS.near, UNIFORMS.far)),
  exp2: tslFog(UNIFORMS.color, tslDensityFogFactor(UNIFORMS.density)),
};

const isFogDescriptor = (value: unknown): value is FogDescriptor =>
  Predicate.isObject(value) && "density" in value && "near" in value && "color" in value;

export const fogNodeOf = (descriptor: FogDescriptor): TslHookInput => {
  const { red, green, blue } = descriptor.color;
  UNIFORMS.color.value = [red, green, blue];
  UNIFORMS.near.value = descriptor.near;
  UNIFORMS.far.value = descriptor.far;
  UNIFORMS.density.value = descriptor.density;
  return FOG_NODES[descriptor.kind];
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
