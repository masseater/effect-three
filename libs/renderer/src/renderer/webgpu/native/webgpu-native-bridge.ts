import { Effect, Option, Predicate } from "effect";

import type { DeviceLostInfo } from "#/renderer/contract.ts";
import type {
  WebGpuBindGroupSpec,
  WebGpuBufferDescriptor,
  WebGpuBufferLike,
  WebGpuCommandEncoderLike,
  WebGpuComputePassLike,
  WebGpuComputePipelineSpec,
  WebGpuDeviceLike,
  WebGpuNativeDeviceLike,
  WebGpuPipelineLike,
  WebGpuQueueLike,
  WebGpuRenderPassLike,
  WebGpuRenderPipelineSpec,
  WebGpuSamplerDescriptor,
  WebGpuShaderModuleDescriptor,
  WebGpuTextureDescriptor,
  WebGpuTextureLike,
} from "#/renderer/scene-input/index.ts";
import { makeWebGpuClock } from "#/renderer/timing/index.ts";
import type { WebGpuClock } from "#/renderer/timing/index.ts";

import {
  beginNativeRenderPass,
  buildNativeRenderPipelineDesc,
  makeTables,
  toNativeBindEntries,
  toNativeExtent3D,
  wrapComputePass,
  wrapPipeline,
  wrapQueue,
  wrapTexture,
} from "./webgpu-native-helpers.ts";
import type { NativeHandleTables, PassTiming } from "./webgpu-native-helpers.ts";

const deviceHasTimestampQuery = (device: GPUDevice): boolean =>
  "features" in device &&
  Predicate.isObject(device.features) &&
  "has" in device.features &&
  device.features.has("timestamp-query");

const isNativeGpuTexture = (tex: object): tex is GPUTexture =>
  "width" in tex && "height" in tex && "format" in tex;

const toNativeCopyTexInfo = (
  texture: GPUTexture,
  spec: Readonly<{ mipLevel?: number; origin?: readonly [number, number, number] }>,
): GPUTexelCopyTextureInfo => {
  const desc: GPUTexelCopyTextureInfo = { texture };
  if (Predicate.isNotUndefined(spec.mipLevel)) {
    desc.mipLevel = spec.mipLevel;
  }
  if (Predicate.isNotUndefined(spec.origin)) {
    desc.origin = [...spec.origin];
  }
  return desc;
};

/** @hime5 renderer.renderer.webgpu-native-bridge.empty-binding */
type EmptyBinding = Readonly<Record<string, never>>;

class NativeWebGpuBridge implements WebGpuDeviceLike {
  readonly #device: GPUDevice;
  readonly #tables: NativeHandleTables;
  public readonly queue: WebGpuQueueLike;
  public readonly hasTimestampQueries: boolean;
  public readonly clock: Option.Option<WebGpuClock>;
  public readonly lost: Promise<DeviceLostInfo> | undefined;

  public constructor(device: GPUDevice) {
    this.#device = device;
    this.#tables = makeTables();
    this.queue = wrapQueue(device, this.#tables);
    this.hasTimestampQueries = deviceHasTimestampQuery(device);
    this.clock = Option.liftPredicate(device, deviceHasTimestampQuery).pipe(
      Option.map(makeWebGpuClock),
    );
    this.lost = device.lost;
  }

  public hasFeature(name: string): boolean {
    return this.#device.features.has(name);
  }

  public borrowTexture(native: object): Option.Option<WebGpuTextureLike> {
    return Option.liftPredicate(native, isNativeGpuTexture).pipe(
      Option.map((texture) => wrapTexture(texture, this.#tables)),
    );
  }

  public registerExternalTexture(tex: WebGpuTextureLike): WebGpuTextureLike {
    if (isNativeGpuTexture(tex)) {
      return wrapTexture(tex, this.#tables);
    }
    return tex;
  }

  public createShaderModule(descriptor: WebGpuShaderModuleDescriptor): GPUShaderModule {
    const mod = this.#device.createShaderModule(descriptor);
    this.#tables.modules.set(mod, mod);
    return mod;
  }

  public createBuffer(descriptor: WebGpuBufferDescriptor): WebGpuBufferLike {
    const buf = this.#device.createBuffer(descriptor);
    this.#tables.buffers.set(buf, buf);
    return buf;
  }

  public createTexture(descriptor: WebGpuTextureDescriptor): WebGpuTextureLike {
    return wrapTexture(
      this.#device.createTexture({ ...descriptor, size: toNativeExtent3D(descriptor.size) }),
      this.#tables,
    );
  }

  public createSampler(descriptor?: WebGpuSamplerDescriptor): GPUSampler {
    const sampler = this.#device.createSampler(descriptor);
    this.#tables.samplers.set(sampler, sampler);
    return sampler;
  }

  public createRenderPipeline(spec: WebGpuRenderPipelineSpec): WebGpuPipelineLike {
    const vertMod = this.#tables.modules.get(spec.vertModule);
    const fragMod = this.#tables.modules.get(spec.fragModule);
    if (Predicate.isUndefined(vertMod) || Predicate.isUndefined(fragMod)) {
      return { getBindGroupLayout: (): object => ({}) };
    }
    const nativePipe = this.#device.createRenderPipeline(
      buildNativeRenderPipelineDesc(spec, vertMod, fragMod),
    );
    const wrapped = wrapPipeline(nativePipe, this.#tables);
    this.#tables.renderPipelines.set(wrapped, nativePipe);
    return wrapped;
  }

  public createRenderPipelineAsync(spec: WebGpuRenderPipelineSpec): Promise<WebGpuPipelineLike> {
    const vertMod = this.#tables.modules.get(spec.vertModule);
    const fragMod = this.#tables.modules.get(spec.fragModule);
    if (Predicate.isUndefined(vertMod) || Predicate.isUndefined(fragMod)) {
      return Promise.resolve({ getBindGroupLayout: (): object => ({}) });
    }
    const desc = buildNativeRenderPipelineDesc(spec, vertMod, fragMod);
    return Effect.runPromise(
      Effect.promise(() => this.#device.createRenderPipelineAsync(desc)).pipe(
        Effect.map((nativePipe) => {
          const wrapped = wrapPipeline(nativePipe, this.#tables);
          this.#tables.renderPipelines.set(wrapped, nativePipe);
          return wrapped;
        }),
      ),
    );
  }

  public createComputePipeline(spec: WebGpuComputePipelineSpec): WebGpuPipelineLike {
    const mod = this.#tables.modules.get(spec.module);
    if (Predicate.isUndefined(mod)) {
      return { getBindGroupLayout: (): object => ({}) };
    }
    const nativePipe = this.#device.createComputePipeline({
      layout: "auto",
      compute: { module: mod, entryPoint: spec.entryPoint },
    });
    const wrapped = wrapPipeline(nativePipe, this.#tables);
    this.#tables.computePipelines.set(wrapped, nativePipe);
    return wrapped;
  }

  public createComputePipelineAsync(spec: WebGpuComputePipelineSpec): Promise<WebGpuPipelineLike> {
    const mod = this.#tables.modules.get(spec.module);
    if (Predicate.isUndefined(mod)) {
      return Promise.resolve({ getBindGroupLayout: (): object => ({}) });
    }
    return Effect.runPromise(
      Effect.promise(() =>
        this.#device.createComputePipelineAsync({
          layout: "auto",
          compute: { module: mod, entryPoint: spec.entryPoint },
        }),
      ).pipe(
        Effect.map((nativePipe) => {
          const wrapped = wrapPipeline(nativePipe, this.#tables);
          this.#tables.computePipelines.set(wrapped, nativePipe);
          return wrapped;
        }),
      ),
    );
  }

  public createBindGroup(spec: WebGpuBindGroupSpec): GPUBindGroup | EmptyBinding {
    const layout = this.#tables.layouts.get(spec.layout);
    if (Predicate.isUndefined(layout)) {
      return {};
    }
    const group = this.#device.createBindGroup({
      layout,
      entries: toNativeBindEntries(spec.entries, this.#tables),
    });
    this.#tables.bindGroups.set(group, group);
    return group;
  }

  public createCommandEncoder(): WebGpuCommandEncoderLike {
    const enc = this.#device.createCommandEncoder();
    const tables = this.#tables;
    const nextTiming = (): PassTiming =>
      this.clock.pipe(
        Option.flatMap((clock) => clock.nextPass()),
        Option.match({
          onNone: () => ({}),
          onSome: (timestampWrites) => ({ timestampWrites }),
        }),
      );
    return {
      beginRenderPass: (spec): WebGpuRenderPassLike =>
        beginNativeRenderPass(enc, { ...spec, nextTiming }, tables),
      beginComputePass: (): WebGpuComputePassLike =>
        wrapComputePass(enc.beginComputePass(nextTiming()), tables),
      copyTextureToBuffer: (source, destination, copySize): void => {
        const nativeTex = tables.textures.get(source.texture);
        const nativeBuf = tables.buffers.get(destination.buffer);
        if (Predicate.isNotUndefined(nativeTex) && Predicate.isNotUndefined(nativeBuf)) {
          enc.copyTextureToBuffer(
            toNativeCopyTexInfo(nativeTex, source),
            {
              buffer: nativeBuf,
              bytesPerRow: destination.bytesPerRow,
              rowsPerImage: destination.rowsPerImage,
            },
            copySize,
          );
        }
      },
      copyTextureToTexture: (source, destination, copySize): void => {
        const srcTex = tables.textures.get(source.texture);
        const dstTex = tables.textures.get(destination.texture);
        if (Predicate.isNotUndefined(srcTex) && Predicate.isNotUndefined(dstTex)) {
          enc.copyTextureToTexture(
            toNativeCopyTexInfo(srcTex, source),
            toNativeCopyTexInfo(dstTex, destination),
            toNativeExtent3D(copySize),
          );
        }
      },
      finish: (): object => {
        const cmd = enc.finish();
        tables.cmdBuffers.set(cmd, cmd);
        return cmd;
      },
    };
  }

  public destroy(): void {
    this.#device.destroy();
  }
}

const isWebGpuDeviceLike = (
  device: WebGpuNativeDeviceLike | WebGpuDeviceLike,
): device is WebGpuDeviceLike => "createRenderPipeline" in device && "createBindGroup" in device;

export const isNativeGpuDevice = (
  device: WebGpuNativeDeviceLike | WebGpuDeviceLike,
): device is GPUDevice => "features" in device && "limits" in device;

/** @hime5 effect-three.renderer.webgpu-native-bridge.bridged-device */
interface BridgedDevice {
  readonly device: WebGpuDeviceLike;
  readonly wrapSwapTexture: (tex: WebGpuTextureLike) => WebGpuTextureLike;
}

export const bridgeNativeDevice = (device: GPUDevice): BridgedDevice => {
  const bridge = new NativeWebGpuBridge(device);
  return { device: bridge, wrapSwapTexture: (tex) => bridge.registerExternalTexture(tex) };
};

export const bridgeGpuDevice = (
  device: WebGpuNativeDeviceLike | WebGpuDeviceLike,
): Option.Option<BridgedDevice> => {
  if (isNativeGpuDevice(device)) {
    return Option.some(bridgeNativeDevice(device));
  }
  if (isWebGpuDeviceLike(device)) {
    return Option.some({ device, wrapSwapTexture: (tex) => tex });
  }
  return Option.none();
};
