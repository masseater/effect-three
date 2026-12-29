import { ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { Schema } from "effect";
import type { Effect, Fiber } from "effect";

import type { createPipeline } from "#/postprocessing/index.ts";
import type {
  BackendKind,
  CameraState,
  LightDescriptor,
  MaterialDescriptor,
  RenderBundleDescriptor,
  RenderStats,
  RgbColor,
  SceneNode,
  TextureDescriptor,
  ToneMappingKind,
} from "#/types.ts";

const taggedError = Schema.TaggedError;

export class RendererError extends taggedError<RendererError, { readonly brand: unique symbol }>()(
  "RendererError",
  { backend: Schema.String, message: Schema.String },
) {}

/** @hime5 effect-three.renderer.scene-types.canvas-surface */
export interface CanvasSurface {
  readonly width: number;
  readonly height: number;
  readonly getContext: (contextId: string, options?: Readonly<Record<string, unknown>>) => unknown;
}

/** @hime5 effect-three.renderer.scene-types.gpu-buffer-like */
export interface WebGpuBufferLike {
  readonly mapAsync: (mode: number, offset?: number, size?: number) => Promise<void>;
  readonly getMappedRange: (offset?: number, size?: number) => ArrayBuffer;
  readonly unmap: () => void;
  readonly destroy: () => void;
}

/** @hime5 effect-three.renderer.scene-types.gpu-texture-like */
export interface WebGpuTextureLike {
  readonly createView: (descriptor?: GPUTextureViewDescriptor) => object;
  readonly destroy: () => void;
}

/** @hime5 effect-three.renderer.scene-types.gpu-pipeline-like */
export interface WebGpuPipelineLike {
  readonly getBindGroupLayout: (index: number) => object;
}

/** @hime5 effect-three.renderer.scene-types.gpu-render-pipe-spec */
export interface WebGpuRenderPipelineSpec {
  readonly vertModule: object;
  readonly fragModule: object;
  readonly vertexBuffers: readonly GPUVertexBufferLayout[];
  readonly targets: readonly GPUColorTargetState[];
  readonly cullMode: GPUCullMode;
  readonly depthWriteEnabled: boolean;
  readonly depthCompare: GPUCompareFunction;
}

/** @hime5 effect-three.renderer.scene-types.gpu-compute-pipe-spec */
export interface WebGpuComputePipelineSpec {
  readonly module: object;
  readonly entryPoint: string;
}

/** @hime5 effect-three.renderer.scene-types.gpu-bind-entry-spec */
type WebGpuBindEntryResource =
  | Readonly<{
      kind: "buffer";
      buffer: GPUBuffer | WebGpuBufferLike;
      offset?: number;
      size?: number;
    }>
  | Readonly<{ kind: "texture-view"; view: object }>
  | Readonly<{ kind: "sampler"; sampler: object }>;

/** @hime5 effect-three.renderer.scene-types.gpu-bind-entry */
export interface WebGpuBindEntry {
  readonly binding: number;
  readonly resource: WebGpuBindEntryResource;
}

/** @hime5 effect-three.renderer.scene-types.gpu-bind-group-spec */
export interface WebGpuBindGroupSpec {
  readonly layout: object;
  readonly entries: readonly WebGpuBindEntry[];
}

/** @hime5 effect-three.renderer.scene-types.gpu-render-pass-spec */
export interface WebGpuRenderPassSpec {
  readonly colorView: object;
  readonly clearColor: readonly [number, number, number, number];
  readonly depthView: object;
}

/** @hime5 effect-three.renderer.scene-types.gpu-render-pass-like */
export interface WebGpuRenderPassLike {
  readonly setPipeline: (pipeline: WebGpuPipelineLike) => void;
  readonly setBindGroup: (index: number, bindGroup: object) => void;
  readonly setVertexBuffer: (slot: number, buffer: WebGpuBufferLike) => void;
  readonly setIndexBuffer: (buffer: WebGpuBufferLike, format: GPUIndexFormat) => void;
  readonly drawIndexed: (
    ...args: readonly [
      indexCount: number,
      instanceCount?: number,
      firstIndex?: number,
      baseVertex?: number,
      firstInstance?: number,
    ]
  ) => void;
  readonly end: () => void;
}

/** @hime5 effect-three.renderer.scene-types.gpu-compute-pass-like */
export interface WebGpuComputePassLike {
  readonly setPipeline: (pipeline: WebGpuPipelineLike) => void;
  readonly setBindGroup: (index: number, bindGroup: object) => void;
  readonly dispatchWorkgroups: (
    workgroupCountX: number,
    workgroupCountY?: number,
    workgroupCountZ?: number,
  ) => void;
  readonly end: () => void;
}

/** @hime5 effect-three.renderer.scene-types.gpu-encoder-like */
export interface WebGpuCommandEncoderLike {
  readonly beginRenderPass: (descriptor: WebGpuRenderPassSpec) => WebGpuRenderPassLike;
  readonly beginComputePass: () => WebGpuComputePassLike;
  readonly copyTextureToBuffer: (
    source: Readonly<{ texture: WebGpuTextureLike; origin: readonly [number, number, number] }>,
    destination: Readonly<{ buffer: WebGpuBufferLike; bytesPerRow: number; rowsPerImage: number }>,
    copySize: Readonly<{ width: number; height?: number; depthOrArrayLayers?: number }>,
  ) => void;
  readonly finish: () => object;
}

/** @hime5 effect-three.renderer.scene-types.gpu-queue-like */
export interface WebGpuQueueLike {
  readonly writeBuffer: (
    ...args: readonly [
      buffer: WebGpuBufferLike,
      bufferOffset: number,
      data: BufferSource | SharedArrayBuffer,
      dataOffset?: number,
      size?: number,
    ]
  ) => void;
  readonly writeTexture: (
    ...args: readonly [
      destination: Readonly<{ texture: WebGpuTextureLike }>,
      data: BufferSource | SharedArrayBuffer,
      dataLayout: GPUTexelCopyBufferLayout,
      size: Readonly<{ width: number; height?: number; depthOrArrayLayers?: number }>,
    ]
  ) => void;
  readonly submit: (commandBuffers: Iterable<object>) => void;
}

/** @hime5 effect-three.renderer.scene-types.gpu-device-like */
export interface WebGpuDeviceLike {
  readonly queue: WebGpuQueueLike;
  readonly createShaderModule: (descriptor: GPUShaderModuleDescriptor) => object;
  readonly createBuffer: (descriptor: GPUBufferDescriptor) => WebGpuBufferLike;
  readonly createTexture: (descriptor: GPUTextureDescriptor) => WebGpuTextureLike;
  readonly createSampler: (descriptor?: GPUSamplerDescriptor) => object;
  readonly createRenderPipeline: (descriptor: WebGpuRenderPipelineSpec) => WebGpuPipelineLike;
  readonly createComputePipeline: (descriptor: WebGpuComputePipelineSpec) => WebGpuPipelineLike;
  readonly createBindGroup: (descriptor: WebGpuBindGroupSpec) => object;
  readonly createCommandEncoder: () => WebGpuCommandEncoderLike;
  readonly destroy: () => void;
}

/** @hime5 effect-three.renderer.backends.config */
export interface RendererConfig {
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  readonly toneMapping: ToneMappingKind;
  readonly toneMappingExposure: number;
  readonly preserveDrawingBuffer: boolean;
  readonly canvas?: HTMLCanvasElement | OffscreenCanvas | CanvasSurface;
  readonly gpuDevice?: GPUDevice | WebGpuDeviceLike;
  readonly gpuContext?: GPUCanvasContext;
  readonly gpuFormat?: GPUTextureFormat;
}

/** @hime5 effect-three.renderer.scene-types.scene-render-input */
export interface SceneRenderInput {
  readonly scene: SceneNode;
  readonly camera: CameraState;
  readonly materials: Readonly<Record<string, MaterialDescriptor>>;
  readonly lights?: readonly LightDescriptor[];
  readonly textures?: Readonly<Record<string, TextureDescriptor>>;
  readonly clearColor?: RgbColor;
  readonly clearAlpha?: number;
  readonly postPipeline?: ReturnType<typeof createPipeline>;
}

/** @hime5 effect-three.renderer.scene-types.pixel-read-region */
export interface PixelReadRegion {
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
}

/** @hime5 effect-three.renderer.scene-types.compute-binding */
export interface ComputeBindingEntry {
  readonly binding: number;
  readonly buffer: GPUBuffer | WebGpuBufferLike;
  readonly offset?: number;
  readonly size?: number;
}

/** @hime5 effect-three.renderer.scene-types.compute-dispatch-input */
export interface ComputeDispatchInput {
  readonly wgsl: string;
  readonly entryPoint?: string;
  readonly workgroups: readonly [number, number, number];
  readonly bindings?: readonly ComputeBindingEntry[];
}

/** @hime5 effect-three.renderer.backends.service */
export interface GpuRendererService {
  readonly backend: BackendKind;
  readonly renderBundle: (bundle: RenderBundleDescriptor) => Effect.Effect<RenderStats>;
  readonly renderScene: (input: SceneRenderInput) => Effect.Effect<RenderStats>;
  readonly readPixels: (region?: PixelReadRegion) => Effect.Effect<Uint8Array>;
  readonly dispatchCompute: (input: ComputeDispatchInput) => Effect.Effect<void>;
  readonly compileAsync: (shaderSource: string) => Effect.Effect<Fiber.Fiber<number>>;
  readonly toneMapPixel: (
    red: number,
    green: number,
    blue: number,
  ) => readonly [number, number, number];
  readonly getStats: Effect.Effect<RenderStats>;
}

const flagBit = (val: number, place: number): number => Math.floor(val / place) % TWO;

const mergeFlagPair = (acc: number, flag: number): number => {
  const limA = Math.max(ZERO, Math.trunc(acc));
  const limB = Math.max(ZERO, Math.trunc(flag));
  const bound = Math.max(limA, limB);
  let out = ZERO;
  for (let place = ONE; place <= bound; place *= TWO) {
    if (flagBit(limA, place) === ONE || flagBit(limB, place) === ONE) {
      out += place;
    }
  }
  return out;
};

export const combineFlags = (flags: readonly number[]): number => {
  let acc = ZERO;
  for (const flag of flags) {
    acc = mergeFlagPair(acc, flag);
  }
  return acc;
};
