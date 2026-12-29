import { BYTE_MAX, FOUR, ONE, ZERO } from "@effect-three/core/numbers";
import { mat4Multiply } from "@effect-three/math/math";
import { Effect, Number as EffNumber, Predicate } from "effect";
import type { Fiber } from "effect";

import { countEnabledPasses, evaluatePipelineBuffer } from "#/postprocessing/index.ts";
import type { BackendKind, ToneMappingKind } from "#/types.ts";

import { rasterizeDrawItem } from "./headless-raster.ts";
import type { GpuRendererService, PixelReadRegion, SceneRenderInput } from "./scene-types.ts";
import {
  clampPixelRegion,
  collectSceneDrawItems,
  extractGeometryData,
  resolveAlbedoTexture,
} from "./scene-utils.ts";
import { makeBackendService, noopDispatchCompute } from "./service-shell.ts";

/** @hime5 effect-three.renderer.headless.init-config */
interface HeadlessConfig {
  readonly width: number;
  readonly height: number;
  readonly toneMapping: ToneMappingKind;
  readonly toneMappingExposure: number;
}

/** @hime5 effect-three.renderer.headless.buffers */
interface HeadlessBuffers {
  readonly linearBuf: Float32Array;
  readonly depthBuf: Float32Array;
  readonly colorBuf: Uint8Array;
}

const resolveClearRgba = (input: SceneRenderInput): readonly [number, number, number, number] => {
  const alpha = input.clearAlpha ?? ONE;
  if (Predicate.isNotUndefined(input.clearColor)) {
    return [input.clearColor.red, input.clearColor.green, input.clearColor.blue, alpha];
  }
  return [ZERO, ZERO, ZERO, alpha];
};

const clearBuffers = (buffers: HeadlessBuffers, input: SceneRenderInput): void => {
  const clear = resolveClearRgba(input);
  const pixelCount = buffers.depthBuf.length;
  for (let idx = ZERO; idx < pixelCount; idx += ONE) {
    buffers.linearBuf.set(clear, idx * FOUR);
    buffers.depthBuf[idx] = ONE;
  }
};

const flushLinearToBytes = (source: Float32Array, dest: Uint8Array): void => {
  for (let idx = ZERO; idx < dest.length; idx += ONE) {
    const val = EffNumber.clamp(source[idx] ?? ZERO, { minimum: ZERO, maximum: ONE });
    dest[idx] = Math.round(val * BYTE_MAX);
  }
};

const sliceRegionBytes = (
  colorBuf: Uint8Array,
  size: Readonly<{ width: number; height: number }>,
  region?: PixelReadRegion,
): Uint8Array => {
  const clamped = clampPixelRegion(size.width, size.height, region);
  const out = new Uint8Array(clamped.width * clamped.height * FOUR);
  for (let row = ZERO; row < clamped.height; row += ONE) {
    const srcOff = ((clamped.y + row) * size.width + clamped.x) * FOUR;
    const dstOff = row * clamped.width * FOUR;
    out.set(colorBuf.subarray(srcOff, srcOff + clamped.width * FOUR), dstOff);
  }
  return out;
};

const applyPostIfEnabled = (
  config: HeadlessConfig,
  linearBuf: Float32Array,
  input: SceneRenderInput,
): Float32Array => {
  if (
    Predicate.isNotUndefined(input.postPipeline) &&
    countEnabledPasses(input.postPipeline) > ZERO
  ) {
    return evaluatePipelineBuffer(
      { ...input.postPipeline, width: config.width, height: config.height },
      linearBuf,
    );
  }
  return linearBuf;
};

const runSoftwareScene = (
  config: HeadlessConfig,
  buffers: HeadlessBuffers,
  input: SceneRenderInput,
): Readonly<{ drawCalls: number; triangles: number }> => {
  clearBuffers(buffers, input);
  const draws = collectSceneDrawItems(input);
  const viewProj = mat4Multiply(input.camera.projectionMatrix, input.camera.viewMatrix);
  const target = {
    width: config.width,
    height: config.height,
    linearBuf: buffers.linearBuf,
    depthBuf: buffers.depthBuf,
    isWebGlDepth: input.camera.depthMode === "webgl-neg-one-to-one",
    env: {
      toneMapping: config.toneMapping,
      exposure: config.toneMappingExposure,
      cameraPos: input.camera.position,
      cameraNear: input.camera.near,
      cameraFar: input.camera.far,
      lights: input.lights ?? [],
    },
  };
  let triangles = ZERO;
  for (const item of draws) {
    const geom = extractGeometryData(item.geometry);
    triangles += rasterizeDrawItem(item, geom, {
      viewProj,
      albedoTex: resolveAlbedoTexture(input.textures, item.material.id),
      target,
    });
  }
  flushLinearToBytes(applyPostIfEnabled(config, buffers.linearBuf, input), buffers.colorBuf);
  return { drawCalls: draws.length, triangles };
};

export const createHeadlessRendererService = (
  backend: BackendKind,
  config: HeadlessConfig,
): Effect.Effect<GpuRendererService> => {
  const pixelCount = config.width * config.height;
  const buffers: HeadlessBuffers = {
    linearBuf: new Float32Array(pixelCount * FOUR),
    depthBuf: new Float32Array(pixelCount),
    colorBuf: new Uint8Array(pixelCount * FOUR),
  };
  return makeBackendService({
    backend,
    toneMapping: config.toneMapping,
    toneMappingExposure: config.toneMappingExposure,
    renderScene: (input) => Effect.sync(() => runSoftwareScene(config, buffers, input)),
    readPixels: (region) =>
      Effect.sync(() =>
        sliceRegionBytes(buffers.colorBuf, { width: config.width, height: config.height }, region),
      ),
    dispatchCompute: noopDispatchCompute,
    compileAsync: (shaderSource: string): Effect.Effect<Fiber.Fiber<number>> =>
      Effect.forkChild(Effect.sync(() => shaderSource.length)),
  });
};
