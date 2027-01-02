import { vec3Cross, vec3Dot } from "@effect-three/math/math";
import { NOTHING, VEC2_SIZE, X_OFFSET, Y_OFFSET, Z_OFFSET } from "@effect-three/numbers";

import type { Vec3 } from "#/renderer/contract.ts";
import type { SceneDrawItem } from "#/renderer/scene-input/index.ts";

const columnOf = ({ modelMatrix }: SceneDrawItem, index: number): Vec3 => {
  const start = index * (VEC2_SIZE + VEC2_SIZE);
  return {
    x: modelMatrix[start] ?? NOTHING,
    y: modelMatrix[start + Y_OFFSET] ?? NOTHING,
    zz: modelMatrix[start + Z_OFFSET] ?? NOTHING,
  };
};

export const isMirrored = (item: SceneDrawItem): boolean => {
  const turned = vec3Cross(columnOf(item, X_OFFSET), columnOf(item, Y_OFFSET));
  return item.objectKind !== "sprite" && vec3Dot(turned, columnOf(item, Z_OFFSET)) < NOTHING;
};
