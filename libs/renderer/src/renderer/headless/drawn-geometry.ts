import { computeVertexNormals, toNonIndexed } from "@effect-three/spatial/geometry";
import { Option } from "effect";

import { extractGeometryData } from "#/renderer/scene-collect/index.ts";
import type { ExtractedGeometry } from "#/renderer/scene-collect/index.ts";
import type { SceneDrawItem } from "#/renderer/scene-input/index.ts";

const facetedGeometry = (geometry: SceneDrawItem["geometry"]): SceneDrawItem["geometry"] => {
  const { normal: _unused, ...attributes } = toNonIndexed(geometry).attributes;
  return computeVertexNormals({ ...geometry, attributes, index: Option.none() });
};

export const drawnGeometry = ({ geometry, material }: SceneDrawItem): ExtractedGeometry => {
  if (material.flatShading) {
    return extractGeometryData(facetedGeometry(geometry));
  }
  return extractGeometryData(geometry);
};
