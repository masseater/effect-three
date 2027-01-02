import { LONE_ITEM, WHOLE, X_OFFSET } from "@effect-three/numbers";
import { Array as EffArray, pipe } from "effect";

import { combineFlags } from "#/renderer/flag-bits.ts";
import type { SurfaceOpening } from "#/renderer/frame-state/index.ts";

import { openGlWrites } from "./webgl2-raster.ts";

const clearBits = (
  gl: WebGL2RenderingContext,
  parts: SurfaceOpening["parts"],
): readonly number[] => {
  const bits = [
    { isCleared: parts.color, bit: gl.COLOR_BUFFER_BIT },
    { isCleared: parts.depth, bit: gl.DEPTH_BUFFER_BIT },
    { isCleared: parts.stencil, bit: gl.STENCIL_BUFFER_BIT },
  ];
  const chosen = pipe(
    bits,
    EffArray.filter(({ isCleared }) => isCleared),
  );
  return EffArray.map(({ bit }: Readonly<{ bit: number }>) => bit)(chosen);
};

const clearOutputs = (gl: WebGL2RenderingContext, colors: SurfaceOpening["colors"]): void => {
  for (const [index, color] of colors.entries()) {
    gl.clearBufferfv(gl.COLOR, index, color);
  }
};

export const openGlSurface = (
  gl: WebGL2RenderingContext,
  { rgba, colors, depth, stencil, parts }: SurfaceOpening,
): void => {
  openGlWrites(gl);
  gl.clearColor(...(colors[X_OFFSET] ?? rgba));
  gl.clearDepth(depth);
  gl.clearStencil(stencil);
  const isSplit = colors.length > LONE_ITEM && parts.color;
  gl.clear(combineFlags(clearBits(gl, { ...parts, color: parts.color && !isSplit })));
  gl.clearDepth(WHOLE);
  if (isSplit) {
    clearOutputs(gl, colors);
  }
};
