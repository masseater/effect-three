import { Option, Predicate, String as EffString } from "effect";

import type { MaterialDescriptor } from "#/types.ts";

import type {
  WebGpuRenderPassLike,
  WebGpuStencilState,
  WebGpuTextureFormat,
} from "./scene-types.ts";

export const hasStencilAspect = EffString.endsWith("-stencil8");

const stencilFace = (material: MaterialDescriptor): WebGpuStencilState["stencilFront"] => {
  if (!material.stencilWrite) {
    return {};
  }
  return {
    compare: material.stencilFunc,
    failOp: material.stencilFail,
    depthFailOp: material.stencilZFail,
    passOp: material.stencilZPass,
  };
};

export const gpuStencilState = (
  material: MaterialDescriptor,
  depthFormat: WebGpuTextureFormat | undefined,
): Option.Option<WebGpuStencilState> => {
  if (Predicate.isUndefined(depthFormat) || !hasStencilAspect(depthFormat)) {
    return Option.none();
  }
  const face = stencilFace(material);
  return Option.some({
    stencilFront: face,
    stencilBack: face,
    stencilReadMask: material.stencilFuncMask,
    stencilWriteMask: material.stencilWriteMask,
  });
};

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
