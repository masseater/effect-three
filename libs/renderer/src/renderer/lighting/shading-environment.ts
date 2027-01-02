import { Option } from "effect";

import { environmentSource } from "#/renderer/frame-state/index.ts";
import { inlineHook, local, surfaceInput } from "#/renderer/surface-nodes/index.ts";
import type { SurfaceNode } from "#/renderer/surface-nodes/index.ts";
import type { MaterialDescriptor } from "#/types.ts";

import { envRadiance } from "./shading-functions.ts";
import type { RadianceLookup } from "./shading-functions.ts";

export const environmentReader = (
  material: MaterialDescriptor,
): ((lookup: RadianceLookup) => SurfaceNode) => {
  const { node } = environmentSource(material);
  if (Option.isNone(node)) {
    return envRadiance;
  }
  const intensity = surfaceInput("environment").x;
  return () => local(inlineHook(node.value, "vec3").mul(intensity));
};
