import type { createCubeCamera } from "@effect-three/spatial/cameras";
import { Schema } from "effect";
import type { Effect, Fiber, Option } from "effect";

import type {
  ClearParts,
  CubeRenderTargetHandle,
  DeviceLostInfo,
  DrawOrder,
  DrawPrimitiveTopology,
  FrameInfo,
  PassTimingEntry,
  ProfileResult,
  RenderInspector,
} from "#/renderer/contract.ts";
import type { GpuClock } from "#/renderer/timing/index.ts";
import type {
  BackendInfo,
  BackendKind,
  DepthFuncMode,
  MaterialInput,
  RenderBundleDescriptor,
  RenderStats,
  MrtHandle,
  RenderTargetHandle,
  RgbColor,
  StencilOpMode,
  TextureInput,
  TextureRegionUpload,
  ToneMappingKind,
  ViewportRect,
  DepthTextureHandle,
  FramebufferTextureHandle,
} from "#/types.ts";

import type {
  CanvasSurface,
  CanvasTargetHandle,
  PixelReadRegion,
  PmremOptions,
  SceneEnvironment,
  SceneRenderInput,
  WebGpuBufferDescriptor,
  WebGpuColorTargetState,
  WebGpuCullMode,
  WebGpuIndexFormat,
  WebGpuSamplerDescriptor,
  WebGpuShaderModuleDescriptor,
  WebGpuTextureDescriptor,
  WebGpuTextureFormat,
  WebGpuTextureViewDescriptor,
} from "./scene-collect-helpers.ts";
import type { WebGpuVertexBufferLayout } from "./vertex-layout.ts";

const taggedError = Schema.TaggedError;

export class RendererError extends taggedError<RendererError, { readonly brand: unique symbol }>()(
  "RendererError",
  { backend: Schema.String, message: Schema.String },
) {}

/** @hime5 effect-three.renderer.scene-types.gpu-buffer-like */
export interface WebGpuBufferLike {
  readonly mapAsync: (mode: number, offset?: number, size?: number) => Promise<void>;
  readonly getMappedRange: (offset?: number, size?: number) => ArrayBuffer;
  readonly unmap: () => void;
  readonly destroy: () => void;
}

/** @hime5 effect-three.renderer.scene-types.gpu-texture-like */
export interface WebGpuTextureLike {
  readonly createView: (descriptor?: WebGpuTextureViewDescriptor) => object;
  readonly destroy: () => void;
}

/** @hime5 effect-three.renderer.scene-types.gpu-native-device-like */
export interface WebGpuNativeDeviceLike {
  readonly queue: object;
  readonly createCommandEncoder: () => object;
  readonly destroy: () => void;
  readonly lost?: Promise<unknown>;
  readonly features?: Readonly<{ has: (feature: string) => boolean }>;
  readonly adapterInfo?: Readonly<{
    vendor?: string;
    architecture?: string;
    description?: string;
    isFallbackAdapter?: boolean;
  }>;
}

/** @hime5 effect-three.renderer.scene-types.gpu-canvas-ctx-like */
export interface WebGpuCanvasContextLike {
  readonly configure: (
    configuration: Readonly<{
      device: WebGpuNativeDeviceLike;
      format: WebGpuTextureFormat;
      usage?: number;
      alphaMode?: "opaque" | "premultiplied";
    }>,
  ) => void;
  readonly getCurrentTexture: () => WebGpuTextureLike;
  readonly unconfigure?: () => void;
}

/** @hime5 effect-three.renderer.scene-types.gpu-pipeline-like */
export interface WebGpuPipelineLike {
  readonly getBindGroupLayout: (index: number) => object;
}

/** @hime5 effect-three.renderer.scene-types.gpu-stencil-face */
interface WebGpuStencilFace {
  readonly compare?: DepthFuncMode;
  readonly failOp?: StencilOpMode;
  readonly depthFailOp?: StencilOpMode;
  readonly passOp?: StencilOpMode;
}

/** @hime5 effect-three.renderer.scene-types.gpu-stencil-state */
export interface WebGpuStencilState {
  readonly stencilFront: WebGpuStencilFace;
  readonly stencilBack: WebGpuStencilFace;
  readonly stencilReadMask: number;
  readonly stencilWriteMask: number;
}

/** @hime5 effect-three.renderer.scene-types.gpu-render-pipe-spec */
export interface WebGpuRenderPipelineSpec {
  readonly vertModule: object;
  readonly fragModule: object;
  readonly vertexBuffers: readonly WebGpuVertexBufferLayout[];
  readonly targets: readonly WebGpuColorTargetState[];
  readonly cullMode: WebGpuCullMode;
  readonly isMirrored?: boolean;
  readonly depthWriteEnabled: boolean;
  readonly depthCompare: DepthFuncMode;
  readonly topology?: DrawPrimitiveTopology;
  readonly depthFormat?: WebGpuTextureFormat;
  readonly depthBias?: number;
  readonly depthBiasSlopeScale?: number;
  readonly stencil?: WebGpuStencilState;
  readonly hasDepth?: boolean;
  readonly samples?: number;
  readonly alphaToCoverage?: boolean;
}

/** @hime5 effect-three.renderer.scene-types.gpu-compute-pipe-spec */
export interface WebGpuComputePipelineSpec {
  readonly module: object;
  readonly entryPoint: string;
}

/** @hime5 effect-three.renderer.scene-types.gpu-bind-entry-spec */
type WebGpuBindEntryResource =
  | Readonly<{ kind: "buffer"; buffer: WebGpuBufferLike; offset?: number; size?: number }>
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

/** @hime5 effect-three.renderer.scene-types.gpu-color-attachment */
export interface WebGpuColorAttachmentSpec {
  readonly view: object;
  readonly clearColor: readonly [number, number, number, number];
  readonly depthSlice?: number;
  readonly resolveView?: object;
}

/** @hime5 effect-three.renderer.scene-types.gpu-load-op */
export type WebGpuLoadOp = "clear" | "load";

/** @hime5 effect-three.renderer.scene-types.gpu-render-pass-spec */
export interface WebGpuRenderPassSpec {
  readonly colorView: object;
  readonly clearColor: readonly [number, number, number, number];
  readonly depthView: object;
  readonly colorAttachments?: readonly WebGpuColorAttachmentSpec[];
  readonly depthOnly?: boolean;
  readonly hasDepth?: boolean;
  readonly loadOp?: WebGpuLoadOp;
  readonly depthLoadOp?: WebGpuLoadOp;
  readonly stencilLoadOp?: WebGpuLoadOp;
  readonly clearDepth?: number;
  readonly clearStencil?: number;
}

/** @hime5 effect-three.renderer.scene-types.gpu-render-pass-like */
export interface WebGpuRenderPassLike {
  readonly setPipeline: (pipeline: WebGpuPipelineLike) => void;
  readonly setBindGroup: (index: number, bindGroup: object) => void;
  readonly setVertexBuffer: (slot: number, buffer: WebGpuBufferLike) => void;
  readonly setIndexBuffer: (buffer: WebGpuBufferLike, format: WebGpuIndexFormat) => void;
  readonly setViewport?: (
    ...args: readonly [number, number, number, number, number, number]
  ) => void;
  readonly setScissorRect?: (...args: readonly [number, number, number, number]) => void;
  readonly setStencilReference?: (reference: number) => void;
  readonly setBlendConstant?: (...rgba: readonly [number, number, number, number]) => void;
  readonly draw?: (...args: readonly [number, number?, number?, number?]) => void;
  readonly drawIndexed: (...args: readonly [number, number?, number?, number?, number?]) => void;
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
    source: Readonly<{
      texture: WebGpuTextureLike;
      origin: readonly [number, number, number];
      mipLevel?: number;
    }>,
    destination: Readonly<{ buffer: WebGpuBufferLike; bytesPerRow: number; rowsPerImage: number }>,
    copySize: Readonly<{ width: number; height?: number; depthOrArrayLayers?: number }>,
  ) => void;
  readonly copyTextureToTexture?: (
    source: Readonly<{
      texture: WebGpuTextureLike;
      mipLevel?: number;
      origin?: readonly [number, number, number];
    }>,
    destination: Readonly<{
      texture: WebGpuTextureLike;
      mipLevel?: number;
      origin?: readonly [number, number, number];
    }>,
    copySize: Readonly<{ width: number; height?: number; depthOrArrayLayers?: number }>,
  ) => void;
  readonly finish: () => object;
}

/** @hime5 effect-three.renderer.scene-types.gpu-queue-like */
export interface WebGpuQueueLike {
  readonly writeBuffer: (
    ...args: readonly [WebGpuBufferLike, number, BufferSource | SharedArrayBuffer, number?, number?]
  ) => void;
  readonly writeTexture: (
    ...args: readonly [
      Readonly<{
        texture: WebGpuTextureLike;
        mipLevel?: number;
        origin?: readonly [number, number, number];
      }>,
      BufferSource | SharedArrayBuffer,
      Readonly<{ offset?: number; bytesPerRow?: number; rowsPerImage?: number }>,
      Readonly<{ width: number; height?: number; depthOrArrayLayers?: number }>,
    ]
  ) => void;
  readonly submit: (commandBuffers: Iterable<object>) => void;
  readonly onSubmittedWorkDone?: () => Promise<void>;
  readonly copyExternalImageToTexture?: (
    source: Readonly<{ source: unknown; flipY?: boolean }>,
    destination: Readonly<{
      texture: WebGpuTextureLike;
      origin?: readonly [number, number, number];
      premultipliedAlpha?: boolean;
    }>,
    copySize: Readonly<{ width: number; height?: number; depthOrArrayLayers?: number }>,
  ) => void;
}

/** @hime5 effect-three.renderer.scene-types.gpu-device-like */
export interface WebGpuDeviceLike {
  readonly hasFeature?: (name: string) => boolean;
  readonly queue: WebGpuQueueLike;
  readonly createShaderModule: (descriptor: WebGpuShaderModuleDescriptor) => object;
  readonly createBuffer: (descriptor: WebGpuBufferDescriptor) => WebGpuBufferLike;
  readonly createTexture: (descriptor: WebGpuTextureDescriptor) => WebGpuTextureLike;
  readonly borrowTexture?: (native: object) => Option.Option<WebGpuTextureLike>;
  readonly createSampler: (descriptor?: WebGpuSamplerDescriptor) => object;
  readonly createRenderPipeline: (descriptor: WebGpuRenderPipelineSpec) => WebGpuPipelineLike;
  readonly createComputePipeline: (descriptor: WebGpuComputePipelineSpec) => WebGpuPipelineLike;
  readonly createRenderPipelineAsync?: (
    descriptor: WebGpuRenderPipelineSpec,
  ) => Promise<WebGpuPipelineLike>;
  readonly createComputePipelineAsync?: (
    descriptor: WebGpuComputePipelineSpec,
  ) => Promise<WebGpuPipelineLike>;
  readonly createBindGroup: (descriptor: WebGpuBindGroupSpec) => object;
  readonly createCommandEncoder: () => WebGpuCommandEncoderLike;
  readonly destroy: () => void;
  readonly lost?: Promise<DeviceLostInfo> | undefined;
  readonly adapterInfo?: Readonly<{
    vendor?: string;
    architecture?: string;
    description?: string;
    isFallbackAdapter?: boolean;
  }>;
  readonly hasTimestampQueries?: boolean;
  readonly clock?: Option.Option<GpuClock>;
}

/** @hime5 effect-three.renderer.scene-types.frame-copy-texture */
export type FrameCopyTexture = FramebufferTextureHandle | DepthTextureHandle;

/** @hime5 effect-three.renderer.backends.config */
export interface RendererConfig {
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  readonly toneMapping: ToneMappingKind;
  readonly toneMappingExposure: number;
  readonly preserveDrawingBuffer: boolean;
  readonly alpha?: boolean;
  readonly antialias?: boolean;
  readonly samples?: number;
  readonly stencil?: boolean;
  readonly forceWebGl?: boolean;
  readonly powerPreference?: "low-power" | "high-performance";
  readonly canvas?: HTMLCanvasElement | OffscreenCanvas | CanvasSurface;
  readonly gpuDevice?: WebGpuNativeDeviceLike | WebGpuDeviceLike;
  readonly gpuContext?: WebGpuCanvasContextLike;
  readonly gpuFormat?: WebGpuTextureFormat;
}

/** @hime5 effect-three.renderer.scene-types.compute-buffer-binding */
export interface ComputeBufferBinding {
  readonly kind?: "buffer";
  readonly binding: number;
  readonly buffer: WebGpuBufferLike;
  readonly offset?: number;
  readonly size?: number;
}

/** @hime5 effect-three.renderer.scene-types.compute-texture-binding */
export interface ComputeTextureBinding {
  readonly kind: "storage-texture" | "sampled-texture";
  readonly binding: number;
  readonly texture: WebGpuTextureLike | TextureInput;
  readonly view?: object;
}

/** @hime5 effect-three.renderer.scene-types.compute-sampler-binding */
export interface ComputeSamplerBinding {
  readonly kind: "sampler";
  readonly binding: number;
  readonly sampler: object;
}

/** @hime5 effect-three.renderer.scene-types.compute-binding */
export type ComputeBindingEntry =
  | ComputeBufferBinding
  | ComputeTextureBinding
  | ComputeSamplerBinding;

/** @hime5 effect-three.renderer.scene-types.compute-dispatch-input */
export interface ComputeDispatchInput {
  readonly wgsl: string;
  readonly entryPoint?: string;
  readonly workgroups: readonly [number, number, number];
  readonly bindings?: readonly ComputeBindingEntry[];
}

/** @hime5 effect-three.renderer.scene-types.compute-pass-spec */
export interface ComputePassSpec {
  readonly id?: string;
  readonly wgsl: string;
  readonly entryPoint?: string;
  readonly dispatchSize: readonly [number, number, number];
  readonly bindings?: readonly ComputeBindingEntry[];
}

/** @hime5 effect-three.renderer.scene-types.compute-pass-handle */
export interface ComputePassHandle {
  readonly id: string;
  readonly wgsl: string;
  readonly entryPoint: string;
  readonly dispatchSize: readonly [number, number, number];
  readonly bindings: readonly ComputeBindingEntry[];
  readonly disposed: boolean;
  readonly setDispatchSize: (x: number, y: number, zz: number) => void;
  readonly setBindings: (bindings: readonly ComputeBindingEntry[]) => void;
  readonly dispose: () => void;
}

/** @hime5 effect-three.renderer.scene-types.cube-face-write */
export interface CubeFaceWrite {
  readonly source: RenderTargetHandle;
  readonly face: number;
  readonly level: number;
  readonly isLast: boolean;
  readonly isDirect?: boolean;
}

/** @hime5 effect-three.renderer.backends.service */
export interface GpuRendererService {
  readonly gpuClock: Option.Option<GpuClock>;
  readonly backend: BackendKind;
  readonly domElement: Option.Option<HTMLCanvasElement | OffscreenCanvas | CanvasSurface>;
  readonly renderBundle: (bundle: RenderBundleDescriptor) => Effect.Effect<RenderStats>;
  readonly renderScene: (input: SceneRenderInput) => Effect.Effect<RenderStats>;
  readonly readPixels: (region?: PixelReadRegion) => Effect.Effect<Uint8Array>;
  readonly dispatchCompute: (input: ComputeDispatchInput) => Effect.Effect<void>;
  readonly dispatchComputeBatch: (
    passes: readonly (ComputeDispatchInput | ComputePassHandle)[],
  ) => Effect.Effect<void>;
  readonly compileAsync: (shaderSource: string) => Effect.Effect<Fiber.Fiber<number>>;
  readonly toneMapPixel: (
    red: number,
    green: number,
    blue: number,
  ) => readonly [number, number, number];
  readonly getStats: Effect.Effect<RenderStats>;
  readonly initTexture: (texture: TextureInput) => Effect.Effect<void>;
  readonly uploadTextureRegion: (
    texture: TextureInput,
    region: TextureRegionUpload,
  ) => Effect.Effect<void>;
  readonly copyFramebufferToTexture: (
    texture: FrameCopyTexture,
    region?: PixelReadRegion,
  ) => Effect.Effect<void>;
  readonly getNativeDevice: Effect.Effect<Option.Option<GPUDevice | WebGL2RenderingContext>>;
  readonly setRenderTarget: (target: RenderTargetHandle | null) => Effect.Effect<void>;
  readonly getRenderTarget: Effect.Effect<Option.Option<RenderTargetHandle>>;
  readonly setMrt: (mrt: MrtHandle | null) => Effect.Effect<void>;
  readonly getMrt: Effect.Effect<Option.Option<MrtHandle>>;
  readonly setViewport: (rect: ViewportRect | null) => Effect.Effect<void>;
  readonly readRenderTargetPixels: (
    target: RenderTargetHandle,
    region?: PixelReadRegion,
  ) => Effect.Effect<Uint8Array>;
  readonly renderFullscreenQuad: (
    target: RenderTargetHandle | null,
    material: MaterialInput,
  ) => Effect.Effect<void>;
  readonly pmremFromScene: (
    sceneInput: SceneRenderInput,
    options?: PmremOptions,
  ) => Effect.Effect<CubeRenderTargetHandle>;
  readonly pmremFromCubemap: (
    cubemap: SceneEnvironment["map"],
    options?: PmremOptions,
  ) => Effect.Effect<CubeRenderTargetHandle>;
  readonly pmremFromEquirectangular: (
    texture: TextureInput,
    options?: PmremOptions,
  ) => Effect.Effect<CubeRenderTargetHandle>;
  readonly cubeFromEquirectangular: (
    target: CubeRenderTargetHandle,
    texture: TextureInput,
  ) => Effect.Effect<void>;
  readonly updateCubeCamera: (
    camera: ReturnType<typeof createCubeCamera<CubeRenderTargetHandle>>,
    input: Omit<SceneRenderInput, "camera">,
  ) => Effect.Effect<void>;
  readonly createCanvasTarget: (
    canvas: HTMLCanvasElement | OffscreenCanvas | CanvasSurface,
  ) => Effect.Effect<CanvasTargetHandle>;
  readonly getCanvasTarget: Effect.Effect<Option.Option<CanvasTargetHandle>>;
  readonly setCanvasTarget: (target: CanvasTargetHandle | null) => Effect.Effect<void>;
  readonly setSize: (width: number, height: number, updateStyle?: boolean) => Effect.Effect<void>;
  readonly setPixelRatio: (ratio: number) => Effect.Effect<void>;
  readonly getSamples: Effect.Effect<number>;
  readonly getDrawingBufferSize: Effect.Effect<Readonly<{ width: number; height: number }>>;
  readonly setClearColor: (color: RgbColor, alpha?: number) => Effect.Effect<void>;
  readonly setClearDepth: (depth: number) => Effect.Effect<void>;
  readonly setClearStencil: (stencil: number) => Effect.Effect<void>;
  readonly setAutoClear: (parts: boolean | Partial<ClearParts>) => Effect.Effect<void>;
  readonly clear: (parts?: Partial<ClearParts>) => Effect.Effect<void>;
  readonly clearCubeTarget: (
    target: CubeRenderTargetHandle,
    parts?: Partial<ClearParts>,
  ) => Effect.Effect<void>;
  readonly setDrawOrder: (order: DrawOrder) => Effect.Effect<void>;
  readonly setFrameAutoUpdate: (enabled: boolean) => Effect.Effect<void>;
  readonly updateFrame: (delta?: number) => Effect.Effect<number>;
  readonly getFrameInfo: Effect.Effect<FrameInfo>;
  readonly setToneMapping: (kind: ToneMappingKind, exposure?: number) => Effect.Effect<void>;
  readonly getToneMapping: Effect.Effect<ToneMappingKind>;
  readonly getToneMappingExposure: Effect.Effect<number>;
  readonly setShadowMapEnabled: (enabled: boolean) => Effect.Effect<void>;
  readonly getBackendInfo: Effect.Effect<BackendInfo>;
  readonly waitForGpuIdle: Effect.Effect<void>;
  readonly onDeviceLost: (handler: (info: DeviceLostInfo) => void) => Effect.Effect<() => void>;
  readonly setInspector: (inspector: RenderInspector | null) => Effect.Effect<void>;
  readonly profileFrame: <TVal>(
    run: Effect.Effect<TVal>,
  ) => Effect.Effect<Readonly<{ value: TVal; profile: ProfileResult }>>;
  readonly profilePasses: <TVal>(
    run: Effect.Effect<TVal>,
  ) => Effect.Effect<Readonly<{ value: TVal; passes: readonly PassTimingEntry[] }>>;
  readonly sketchPipelines: (draw: () => Effect.Effect<void>) => Effect.Effect<void>;
  readonly drawAhead: (
    draw: (drawn: boolean) => Effect.Effect<void>,
    sweep?: () => Effect.Effect<void>,
  ) => Effect.Effect<void>;
  readonly finishDraws: Effect.Effect<void>;
}
