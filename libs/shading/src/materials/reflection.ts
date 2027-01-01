import { ONE, ZERO } from "@effect-three/core/numbers";
import type { quatFromEuler } from "@effect-three/math/math";

import type { TextureDescriptor } from "#/types.ts";

type EnvironmentTexture = Pick<
  TextureDescriptor,
  "id" | "kind" | "width" | "height" | "mapping" | "minFilter" | "magFilter"
>;

/** @hime5 effect-three.materials.reflection.environment-target */
interface EnvironmentTarget {
  readonly isCube: true;
  readonly texture: EnvironmentTexture;
}

/** @hime5 effect-three.materials.reflection.environment-map */
export type EnvironmentMap = EnvironmentTexture | EnvironmentTarget;

/** @hime5 effect-three.materials.reflection.fields */
export interface MaterialReflection {
  readonly envMap: EnvironmentMap | undefined;
  readonly envMapIntensity: number;
  readonly envMapRotation: Parameters<typeof quatFromEuler>[0];
  readonly combine: "multiply" | "mix" | "add";
  readonly reflectivity: number;
  readonly refractionRatio: number;
}

/** @hime5 effect-three.materials.reflection.default-refraction-ratio */
const DEFAULT_REFRACTION_RATIO = 0.98;

/** @hime5 effect-three.materials.reflection.no-turn */
const NO_TURN: MaterialReflection["envMapRotation"] = { x: ZERO, y: ZERO, zz: ZERO, order: "XYZ" };

export const reflectionDefaults = (options: Partial<MaterialReflection>): MaterialReflection => ({
  envMap: options.envMap,
  envMapIntensity: options.envMapIntensity ?? ONE,
  envMapRotation: options.envMapRotation ?? NO_TURN,
  combine: options.combine ?? "multiply",
  reflectivity: options.reflectivity ?? ONE,
  refractionRatio: options.refractionRatio ?? DEFAULT_REFRACTION_RATIO,
});
