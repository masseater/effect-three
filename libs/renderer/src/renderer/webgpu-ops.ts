import { FOUR, ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { Effect, Predicate } from "effect";

import { combineFlags } from "./scene-types.ts";
import type {
  ComputeBindingEntry,
  ComputeDispatchInput,
  PixelReadRegion,
  WebGpuBindEntry,
  WebGpuBufferLike,
  WebGpuComputePassLike,
  WebGpuDeviceLike,
  WebGpuPipelineLike,
  WebGpuTextureLike,
} from "./scene-types.ts";
import { clampPixelRegion } from "./scene-utils.ts";
import {
  GPU_BUF_COPY_DST,
  GPU_BUF_MAP_READ,
  GPU_MAP_MODE_READ,
  alignBytesPerRow,
} from "./webgpu-pack.ts";

const buildComputeBinding = (item: ComputeBindingEntry): WebGpuBindEntry => {
  if (Predicate.isNotUndefined(item.size)) {
    return {
      binding: item.binding,
      resource: {
        kind: "buffer",
        buffer: item.buffer,
        offset: item.offset ?? ZERO,
        size: item.size,
      },
    };
  }
  return {
    binding: item.binding,
    resource: { kind: "buffer", buffer: item.buffer, offset: item.offset ?? ZERO },
  };
};

const toComputeBindEntries = (
  bindings: readonly ComputeBindingEntry[],
): readonly WebGpuBindEntry[] => {
  const entries: WebGpuBindEntry[] = [];
  for (const item of bindings) {
    entries.push(buildComputeBinding(item));
  }
  return entries;
};

const bindComputeGroupIfPresent = (
  device: WebGpuDeviceLike,
  pass: WebGpuComputePassLike,
  spec: Readonly<{ pipeline: WebGpuPipelineLike; bindings: readonly ComputeBindingEntry[] }>,
): void => {
  if (spec.bindings.length > ZERO) {
    const bindGroup = device.createBindGroup({
      layout: spec.pipeline.getBindGroupLayout(ZERO),
      entries: toComputeBindEntries(spec.bindings),
    });
    pass.setBindGroup(ZERO, bindGroup);
  }
};

export const executeComputePass = (device: WebGpuDeviceLike, input: ComputeDispatchInput): void => {
  const module = device.createShaderModule({ code: input.wgsl });
  const pipeline = device.createComputePipeline({
    module,
    entryPoint: input.entryPoint ?? "main",
  });
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  bindComputeGroupIfPresent(device, pass, { pipeline, bindings: input.bindings ?? [] });
  pass.dispatchWorkgroups(input.workgroups[ZERO], input.workgroups[ONE], input.workgroups[TWO]);
  pass.end();
  device.queue.submit([encoder.finish()]);
};

const unpackPaddedRows = (
  mapped: Uint8Array,
  dims: Readonly<{ width: number; height: number; bytesPerRow: number }>,
): Uint8Array => {
  const rowBytes = dims.width * FOUR;
  const out = new Uint8Array(rowBytes * dims.height);
  for (let row = ZERO; row < dims.height; row += ONE) {
    const srcOff = row * dims.bytesPerRow;
    out.set(mapped.subarray(srcOff, srcOff + rowBytes), row * rowBytes);
  }
  return out;
};

const copyColorToStaging = (
  device: WebGpuDeviceLike,
  texture: WebGpuTextureLike,
  spec: Readonly<{
    staging: WebGpuBufferLike;
    x: number;
    y: number;
    width: number;
    height: number;
    bytesPerRow: number;
  }>,
): void => {
  const encoder = device.createCommandEncoder();
  encoder.copyTextureToBuffer(
    { texture, origin: [spec.x, spec.y, ZERO] },
    { buffer: spec.staging, bytesPerRow: spec.bytesPerRow, rowsPerImage: spec.height },
    { width: spec.width, height: spec.height, depthOrArrayLayers: ONE },
  );
  device.queue.submit([encoder.finish()]);
};

export const readGpuTexturePixels = (
  spec: Readonly<{
    device: WebGpuDeviceLike;
    texture: WebGpuTextureLike;
    width: number;
    height: number;
  }>,
  region?: PixelReadRegion,
): Effect.Effect<Uint8Array> =>
  Effect.scoped(
    Effect.gen(function* readBack() {
      const clamped = clampPixelRegion(spec.width, spec.height, region);
      const bytesPerRow = alignBytesPerRow(clamped.width);
      const staging = yield* Effect.acquireRelease(
        Effect.sync(() =>
          spec.device.createBuffer({
            size: bytesPerRow * clamped.height,
            usage: combineFlags([GPU_BUF_MAP_READ, GPU_BUF_COPY_DST]),
          }),
        ),
        (buf) =>
          Effect.sync(() => {
            buf.destroy();
          }),
      );
      copyColorToStaging(spec.device, spec.texture, { ...clamped, staging, bytesPerRow });
      yield* Effect.promise(() => staging.mapAsync(GPU_MAP_MODE_READ));
      const out = unpackPaddedRows(new Uint8Array(staging.getMappedRange()), {
        width: clamped.width,
        height: clamped.height,
        bytesPerRow,
      });
      staging.unmap();
      return out;
    }),
  );
