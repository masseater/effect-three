import { NOTHING, WHOLE } from "@effect-three/numbers";

import type { TextureDescriptor, Vec2 } from "#/types.ts";

export type MaterialTexture = Pick<TextureDescriptor, "id" | "kind">;

/** @hime5 effect-three.materials.maps.textures */
export interface MaterialMaps {
  readonly map: MaterialTexture | undefined;
  readonly alphaMap: MaterialTexture | undefined;
  readonly aoMap: MaterialTexture | undefined;
  readonly lightMap: MaterialTexture | undefined;
  readonly bumpMap: MaterialTexture | undefined;
  readonly normalMap: MaterialTexture | undefined;
  readonly displacementMap: MaterialTexture | undefined;
  readonly emissiveMap: MaterialTexture | undefined;
  readonly specularMap: MaterialTexture | undefined;
  readonly roughnessMap: MaterialTexture | undefined;
  readonly metalnessMap: MaterialTexture | undefined;
  readonly clearcoatMap: MaterialTexture | undefined;
  readonly clearcoatRoughnessMap: MaterialTexture | undefined;
  readonly clearcoatNormalMap: MaterialTexture | undefined;
  readonly sheenColorMap: MaterialTexture | undefined;
  readonly sheenRoughnessMap: MaterialTexture | undefined;
  readonly iridescenceMap: MaterialTexture | undefined;
  readonly iridescenceThicknessMap: MaterialTexture | undefined;
  readonly specularIntensityMap: MaterialTexture | undefined;
  readonly specularColorMap: MaterialTexture | undefined;
  readonly anisotropyMap: MaterialTexture | undefined;
  readonly diffuseRoughnessMap: MaterialTexture | undefined;
  readonly transmissionMap: MaterialTexture | undefined;
  readonly thicknessMap: MaterialTexture | undefined;
  readonly gradientMap: MaterialTexture | undefined;
  readonly matcap: MaterialTexture | undefined;
}

/** @hime5 effect-three.materials.maps.normal-map-space */
type NormalMapSpace = "tangent-space" | "object-space";

/** @hime5 effect-three.materials.maps.levels */
export interface MaterialMapLevels {
  readonly normalMapType: NormalMapSpace;
  readonly normalScale: Vec2;
  readonly clearcoatNormalScale: Vec2;
  readonly bumpScale: number;
  readonly aoMapIntensity: number;
  readonly lightMapIntensity: number;
  readonly displacementScale: number;
  readonly displacementBias: number;
  readonly iridescenceThicknessMinimum: number;
}

/** @hime5 effect-three.materials.maps.default-film-minimum */
const DEFAULT_FILM_MINIMUM = 100;

/** @hime5 effect-three.materials.maps.default-scale */
const DEFAULT_SCALE: Vec2 = { x: 1, y: 1 };

export const mapDefaults = (options: Partial<MaterialMaps>): MaterialMaps => ({
  map: options.map,
  alphaMap: options.alphaMap,
  aoMap: options.aoMap,
  lightMap: options.lightMap,
  bumpMap: options.bumpMap,
  normalMap: options.normalMap,
  displacementMap: options.displacementMap,
  emissiveMap: options.emissiveMap,
  specularMap: options.specularMap,
  roughnessMap: options.roughnessMap,
  metalnessMap: options.metalnessMap,
  clearcoatMap: options.clearcoatMap,
  clearcoatRoughnessMap: options.clearcoatRoughnessMap,
  clearcoatNormalMap: options.clearcoatNormalMap,
  sheenColorMap: options.sheenColorMap,
  sheenRoughnessMap: options.sheenRoughnessMap,
  iridescenceMap: options.iridescenceMap,
  iridescenceThicknessMap: options.iridescenceThicknessMap,
  specularIntensityMap: options.specularIntensityMap,
  specularColorMap: options.specularColorMap,
  anisotropyMap: options.anisotropyMap,
  diffuseRoughnessMap: options.diffuseRoughnessMap,
  transmissionMap: options.transmissionMap,
  thicknessMap: options.thicknessMap,
  gradientMap: options.gradientMap,
  matcap: options.matcap,
});

export const mapLevelDefaults = (options: Partial<MaterialMapLevels>): MaterialMapLevels => ({
  normalMapType: options.normalMapType ?? "tangent-space",
  normalScale: options.normalScale ?? DEFAULT_SCALE,
  clearcoatNormalScale: options.clearcoatNormalScale ?? DEFAULT_SCALE,
  bumpScale: options.bumpScale ?? WHOLE,
  aoMapIntensity: options.aoMapIntensity ?? WHOLE,
  lightMapIntensity: options.lightMapIntensity ?? WHOLE,
  displacementScale: options.displacementScale ?? WHOLE,
  displacementBias: options.displacementBias ?? NOTHING,
  iridescenceThicknessMinimum: options.iridescenceThicknessMinimum ?? DEFAULT_FILM_MINIMUM,
});
