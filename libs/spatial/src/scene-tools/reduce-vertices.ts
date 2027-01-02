import { worldVerticesOf } from "#/scene/index.ts";
import type { MutableVec3, Object3DChildRef } from "#/types.ts";

export const reduceVertices = <Total>(
  root: Pick<Object3DChildRef, "traverseVisible" | "updateWorldMatrix">,
  combine: (total: Total, vertex: Readonly<MutableVec3>) => Total,
  initial: Total,
): Total => {
  let total = initial;
  root.updateWorldMatrix(true, true);
  root.traverseVisible((object) => {
    for (const vertex of worldVerticesOf(object)) {
      total = combine(total, vertex);
    }
  });
  return total;
};
