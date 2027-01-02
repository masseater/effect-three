import { ZERO } from "@effect-three/core/numbers";

import type { DepthFuncMode, RgbColor, StencilOpMode } from "#/types.ts";

/** @hime5 effect-three.materials.raster.state */
export interface MaterialRaster {
  readonly colorWrite: boolean;
  readonly blendColor: RgbColor;
  readonly blendAlpha: number;
  readonly stencilWrite: boolean;
  readonly stencilFunc: DepthFuncMode;
  readonly stencilRef: number;
  readonly stencilFuncMask: number;
  readonly stencilWriteMask: number;
  readonly stencilFail: StencilOpMode;
  readonly stencilZFail: StencilOpMode;
  readonly stencilZPass: StencilOpMode;
}

/** @hime5 effect-three.materials.raster.defaults */
const DEFAULTS: MaterialRaster = {
  colorWrite: true,
  blendColor: { red: ZERO, green: ZERO, blue: ZERO },
  blendAlpha: ZERO,
  stencilWrite: false,
  stencilFunc: "always",
  stencilRef: ZERO,
  stencilFuncMask: 255,
  stencilWriteMask: 255,
  stencilFail: "keep",
  stencilZFail: "keep",
  stencilZPass: "keep",
};

export const rasterDefaults = ({
  colorWrite = DEFAULTS.colorWrite,
  blendColor = DEFAULTS.blendColor,
  blendAlpha = DEFAULTS.blendAlpha,
  stencilWrite = DEFAULTS.stencilWrite,
  stencilFunc = DEFAULTS.stencilFunc,
  stencilRef = DEFAULTS.stencilRef,
  stencilFuncMask = DEFAULTS.stencilFuncMask,
  stencilWriteMask = DEFAULTS.stencilWriteMask,
  stencilFail = DEFAULTS.stencilFail,
  stencilZFail = DEFAULTS.stencilZFail,
  stencilZPass = DEFAULTS.stencilZPass,
}: Partial<MaterialRaster>): MaterialRaster => ({
  colorWrite,
  blendColor,
  blendAlpha,
  stencilWrite,
  stencilFunc,
  stencilRef,
  stencilFuncMask,
  stencilWriteMask,
  stencilFail,
  stencilZFail,
  stencilZPass,
});
