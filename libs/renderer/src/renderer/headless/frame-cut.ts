import { STEP, VEC4_SIZE } from "@effect-three/numbers";
import { Option } from "effect";

import type { CubeRenderTargetHandle } from "#/renderer/contract.ts";
import type { HeadlessSampleableTex } from "#/renderer/frame-state/index.ts";
import { frameCopyRegion } from "#/renderer/scene-collect/index.ts";
import type { FrameCopyTexture, PixelReadRegion } from "#/renderer/scene-input/index.ts";
import { extractSubRectFloat32 } from "#/renderer/targets/index.ts";
import type { HeadlessCpuBuffers } from "#/renderer/targets/index.ts";

const cutDepth = (
  { depthBuf, width }: Pick<HeadlessCpuBuffers, "depthBuf" | "width">,
  cut: ReturnType<typeof frameCopyRegion>,
): Float32Array => {
  const kept = new Float32Array(cut.width * cut.height);
  for (let row = 0; row < cut.height; row += STEP) {
    const start = (cut.y + row) * width + cut.x;
    kept.set(depthBuf.subarray(start, start + cut.width), row * cut.width);
  }
  return kept;
};

export const cutFrame = (
  input: FrameCopyTexture,
  bufs: HeadlessCpuBuffers,
  region: PixelReadRegion,
): HeadlessSampleableTex => {
  const cut = frameCopyRegion(region, bufs, input);
  const { width, height } = cut;
  const texel = { width, height, depth: 1 } as const;
  if (input.kind === "depth") {
    return { ...texel, format: input.format, depthBuf: cutDepth(bufs, cut) };
  }
  const linearBuf = extractSubRectFloat32(bufs.linearBuf, bufs.width, cut);
  return { ...texel, format: "rgba16float", linearBuf };
};

export type CubeTexture = CubeRenderTargetHandle["texture"];

const turnRows = ({ linearBuf, width, height }: HeadlessCpuBuffers): Float32Array => {
  const stride = width * VEC4_SIZE;
  const turned = new Float32Array(linearBuf.length);
  for (let row = 0; row < height; row += STEP) {
    const start = (height - STEP - row) * stride;
    turned.set(linearBuf.subarray(start, start + stride), row * stride);
  }
  return turned;
};

export const withCubeFace = (
  known: Option.Option<HeadlessSampleableTex>,
  drawn: HeadlessCpuBuffers,
  face: number,
): HeadlessSampleableTex => {
  const cubeFaces = known.pipe(
    Option.flatMap((cube) => Option.fromUndefinedOr(cube.cubeFaces)),
    Option.match({ onNone: () => [], onSome: (faces) => [...faces] }),
  );
  cubeFaces[face] = turnRows(drawn);
  const { width, height } = drawn;
  return { width, height, depth: 6, format: "rgba32float", cubeFaces };
};
