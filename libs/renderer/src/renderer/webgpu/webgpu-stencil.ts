import { Option, Predicate, String as EffString } from "effect";

import type { WebGpuStencilState, WebGpuTextureFormat } from "#/renderer/scene-input/index.ts";
import type { MaterialDescriptor } from "#/types.ts";

export type {
  DepthFuncMode,
  MaterialDescriptor,
  MrtAttachmentSpec,
  ToneMappingKind,
} from "#/types.ts";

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
