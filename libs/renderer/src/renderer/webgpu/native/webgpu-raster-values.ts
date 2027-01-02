import { Predicate } from "effect";

import type { WebGpuRenderPassLike } from "#/renderer/scene-input/index.ts";
import type { MaterialDescriptor } from "#/types.ts";

export const applyGpuRasterValues = (
  pass: WebGpuRenderPassLike,
  material: MaterialDescriptor,
): void => {
  if (material.stencilWrite && Predicate.isNotUndefined(pass.setStencilReference)) {
    pass.setStencilReference(material.stencilRef);
  }
  if (material.blending === "custom" && Predicate.isNotUndefined(pass.setBlendConstant)) {
    const { red, green, blue } = material.blendColor;
    pass.setBlendConstant(red, green, blue, material.blendAlpha);
  }
};
