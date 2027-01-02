import { NOTHING } from "@effect-three/numbers";
import { Option } from "effect";

import type { SceneDrawItem } from "#/renderer/scene-input/index.ts";
import type { MaterialDescriptor } from "#/types.ts";

import { resolveTopology } from "./draw-shapes.ts";

const blends = ({ transparent, transmission, hooks }: MaterialDescriptor): boolean =>
  transparent || transmission > NOTHING || Option.isSome(hooks.backdropNode);

const shapedLike = (
  override: MaterialDescriptor,
  material: MaterialDescriptor,
): MaterialDescriptor => {
  const { alphaTest, alphaMap, displacementMap, displacementScale, displacementBias } = material;
  return {
    ...override,
    alphaTest,
    alphaMap,
    displacementMap,
    displacementScale,
    displacementBias,
    transparent: blends(material),
    hooks: {
      ...override.hooks,
      positionNode: Option.orElse(material.hooks.positionNode, () => override.hooks.positionNode),
    },
  };
};

export const overriddenBy =
  (override: MaterialDescriptor) =>
  (item: SceneDrawItem): SceneDrawItem => {
    if (!item.material.allowOverride) {
      return item;
    }
    const material = shapedLike(override, item.material);
    return { ...item, material, topology: resolveTopology(item.objectKind, material) };
  };
