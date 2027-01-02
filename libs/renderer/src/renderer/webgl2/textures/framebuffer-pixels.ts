import { VEC4_SIZE } from "@effect-three/numbers";
import { Predicate } from "effect";

import {
  packRgbaBytesToFormatBytes,
  packRgbaFloatToFormatBytes,
} from "#/renderer/frame-state/index.ts";
import { clampPixelRegion } from "#/renderer/scene-collect/index.ts";
import type { PixelReadRegion } from "#/renderer/scene-input/index.ts";
import { isFloatTextureFormat } from "#/renderer/targets/index.ts";
import type { TextureFormat } from "#/types.ts";

const readGlPixelsFromFbo = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{
    fbo: WebGLFramebuffer | null;
    width: number;
    height: number;
    format: TextureFormat;
    region?: PixelReadRegion;
  }>,
): Uint8Array => {
  const { x: left, y: top, width, height } = clampPixelRegion(spec.width, spec.height, spec.region);
  const pixelCount = width * height;
  gl.bindFramebuffer(gl.FRAMEBUFFER, spec.fbo);
  if (isFloatTextureFormat(spec.format)) {
    const f32 = new Float32Array(pixelCount * VEC4_SIZE);
    gl.readPixels(left, top, width, height, gl.RGBA, gl.FLOAT, f32);
    return packRgbaFloatToFormatBytes(f32, pixelCount, spec.format);
  }
  const rgba = new Uint8Array(pixelCount * VEC4_SIZE);
  gl.readPixels(left, top, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
  return packRgbaBytesToFormatBytes(rgba, pixelCount, spec.format);
};

export const readGlPixelsOptionalRegion = (
  gl: WebGL2RenderingContext,
  base: Readonly<{
    fbo: WebGLFramebuffer | null;
    width: number;
    height: number;
    format: TextureFormat;
  }>,
  region?: PixelReadRegion,
): Uint8Array => {
  if (Predicate.isNotUndefined(region)) {
    return readGlPixelsFromFbo(gl, { ...base, region });
  }
  return readGlPixelsFromFbo(gl, base);
};
