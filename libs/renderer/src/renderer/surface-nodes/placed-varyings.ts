import { lineDistance, ownViewVaryings } from "./billboard.ts";
import type { SurfaceNode } from "./surface-nodes.ts";
import { tangentVaryings } from "./tangent-frame.ts";

export const placedVaryings = (
  material: Parameters<typeof lineDistance>[0],
): readonly SurfaceNode[] => {
  const nodes = [...ownViewVaryings(material), ...tangentVaryings(material)];
  if (material.kind === "line-dashed") {
    nodes.push(lineDistance(material));
  }
  return nodes;
};
