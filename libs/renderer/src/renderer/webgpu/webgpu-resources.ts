import { NOTHING, NO_ITEMS, STEP, WHOLE } from "@effect-three/numbers";
import { Option, Predicate } from "effect";

import type {
  FrameCopyTexture,
  WebGpuBufferLike,
  WebGpuDeviceLike,
  WebGpuPipelineLike,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "#/renderer/scene-input/index.ts";
import { isTextureHandle, normalizeTextureInput } from "#/renderer/targets/index.ts";
import type {
  RenderTargetHandle,
  TextureDescriptor,
  TextureHandleLike,
  TextureInput,
  TextureRegionUpload,
} from "#/types.ts";

import {
  alignBufferSize,
  allocSizedBufByKind,
  uploadGpuGeometry,
  writeGpuBuffer,
} from "./webgpu-alloc.ts";
import type { GpuGeomBuffers, GpuPoolBufferKind } from "./webgpu-alloc.ts";
import { makeTrackedGpuTex, needsGpuTexRecreate } from "./webgpu-ops.ts";
import type { TrackedGpuTex } from "./webgpu-ops.ts";
import {
  compileMainGpuPipeline,
  compileShadowGpuPipeline,
  pipelineCacheKey,
  shadowPipelineCacheKey,
} from "./webgpu-pipelines.ts";
import type {
  BufferGeometry,
  CachedGpuPipeline,
  CachedShadowPipeline,
  GpuPipelineRequest,
  GpuShadowPipelineRequest,
  GpuUserTextureKind,
} from "./webgpu-pipelines.ts";
import {
  createBuiltinGpuSampler,
  createFallbackTextureByKind,
  createGpuSamplerForDescriptor,
  createWebGpuRtStore,
  destroyAll,
  finishTexHandleUpdate,
  hookDisposeOnce,
  samplerCacheKey,
} from "./webgpu-rt-store.ts";
import type {
  BuiltinGpuSamplerKind,
  ComputePipelineStore,
  GpuCustomRenderTarget,
  GpuRenderTargets,
  ViewportTextureKind,
  WebGpuRtStore,
} from "./webgpu-rt-store.ts";
import {
  borrowGpuTexture,
  createGpuTextureWithMeta,
  resolveGpuMipCount,
  textureDepthLayers,
  uploadGpuTextureData,
  writeGpuTextureRegion,
} from "./webgpu-textures.ts";
import type { CreatedGpuTexture } from "./webgpu-textures.ts";

export type {
  CachedGpuPipeline,
  GpuPipelineRequest,
  GpuUserTextureKind,
} from "./webgpu-pipelines.ts";

/** @hime5 effect-three.renderer.webgpu-res.sized-buf */
interface SizedGpuBuf {
  readonly buffer: WebGpuBufferLike;
  readonly capacity: number;
}

export type FrameCopySlot = Pick<TrackedGpuTex, "texture" | "width" | "height" | "mipLevelCount">;

/** @hime5 effect-three.renderer.webgpu-res.tracker */
export interface WebGpuResourceTracker {
  readonly computePipelines: ComputePipelineStore;
  readonly getPipeline: (req: GpuPipelineRequest) => Option.Option<CachedGpuPipeline>;
  readonly getShadowPipeline: (req: GpuShadowPipelineRequest) => CachedShadowPipeline;
  readonly getGeometryBuffers: (geometry: BufferGeometry, cacheKey?: object) => GpuGeomBuffers;
  readonly getTexture: (input: TextureInput) => WebGpuTextureLike;
  readonly initTexture: (input: TextureInput) => WebGpuTextureLike;
  readonly uploadTextureRegion: (input: TextureInput, region: TextureRegionUpload) => void;
  readonly ensureFrameCopy: (input: FrameCopyTexture, format: WebGpuTextureFormat) => FrameCopySlot;
  readonly getWhiteTexture: () => WebGpuTextureLike;
  readonly getFallbackTexture: (kind: GpuUserTextureKind) => WebGpuTextureLike;
  readonly getSampler: (desc?: TextureDescriptor) => object;
  readonly getBuiltinSampler: (kind: BuiltinGpuSamplerKind) => object;
  readonly writeUniform: (key: string, data: ArrayBufferView) => WebGpuBufferLike;
  readonly writeInstanceBuffer: (key: string, data: Float32Array) => WebGpuBufferLike;
  readonly ensureTargets: (
    width: number,
    height: number,
    format: WebGpuTextureFormat,
  ) => GpuRenderTargets;
  readonly ensureRenderTarget: (rt: RenderTargetHandle) => GpuCustomRenderTarget;
  readonly ensureViewportCopyTexture: (
    kind: ViewportTextureKind,
    spec: Readonly<{ width: number; height: number; format: WebGpuTextureFormat }>,
  ) => WebGpuTextureLike;
  readonly getViewportTexture: (kind: ViewportTextureKind) => Option.Option<WebGpuTextureLike>;
  readonly setViewportTexture: (
    kind: ViewportTextureKind,
    texture: Option.Option<WebGpuTextureLike>,
  ) => void;
  readonly dispose: () => void;
}

const isLentAnew = (entry: TrackedGpuTex, input: TextureInput): boolean =>
  isTextureHandle(input) && input.kind === "external" && input.version !== entry.getVersion();

class GpuResourcePool implements WebGpuResourceTracker {
  public readonly computePipelines: ComputePipelineStore;
  readonly #device: WebGpuDeviceLike;
  readonly #liveBuffers = new Set<WebGpuBufferLike>();
  readonly #liveTextures = new Set<WebGpuTextureLike>();
  readonly #pipelines = new Map<string, CachedGpuPipeline>();
  readonly #shadowPipes = new Map<string, CachedShadowPipeline>();
  readonly #computePipes = new Map<string, WebGpuPipelineLike>();
  readonly #geoms = new WeakMap<object, GpuGeomBuffers>();
  readonly #texMap = new WeakMap<object, TrackedGpuTex>();
  readonly #texById = new Map<string, WebGpuTextureLike>();
  readonly #copyFormats = new WeakMap<object, WebGpuTextureFormat>();
  readonly #samplers = new Map<string, object>();
  readonly #fallbacks = new Map<string, WebGpuTextureLike>();
  readonly #hooked = new WeakSet<object>();
  readonly #uniforms = new Map<string, SizedGpuBuf>();
  readonly #instBufs = new Map<string, SizedGpuBuf>();
  readonly #rtStore: WebGpuRtStore;

  public constructor(device: WebGpuDeviceLike, depthFormat: WebGpuTextureFormat) {
    this.#device = device;
    this.computePipelines = {
      get: (key: string): WebGpuPipelineLike | undefined => this.#computePipes.get(key),
      set: (key: string, pipe: WebGpuPipelineLike): void => {
        this.#computePipes.set(key, pipe);
      },
    };
    this.#rtStore = createWebGpuRtStore(device, {
      depthFormat,
      onBindTexId: (key, tex) => {
        this.#texById.set(key, tex);
      },
      onUnbindTexId: (key, tex) => {
        if (this.#texById.get(key) === tex) {
          this.#texById.delete(key);
        }
      },
      onHookDispose: (rt, onDispose) => {
        hookDisposeOnce(this.#hooked, rt, onDispose);
      },
    });
  }

  #replaceBuffer(oldBuf: WebGpuBufferLike, nextBuf: WebGpuBufferLike): void {
    oldBuf.destroy();
    this.#liveBuffers.delete(oldBuf);
    this.#liveBuffers.add(nextBuf);
  }

  #poolFor(kind: GpuPoolBufferKind): Map<string, SizedGpuBuf> {
    if (kind === "uniform") {
      return this.#uniforms;
    }
    return this.#instBufs;
  }

  #allocAndStorePoolBuf(
    kind: GpuPoolBufferKind,
    key: string,
    spec: Readonly<{ needed: number; existing: SizedGpuBuf | undefined }>,
  ): WebGpuBufferLike {
    const nextBuf = allocSizedBufByKind(this.#device, kind, spec.needed);
    if (Predicate.isNotUndefined(spec.existing)) {
      this.#replaceBuffer(spec.existing.buffer, nextBuf);
    } else {
      this.#liveBuffers.add(nextBuf);
    }
    this.#poolFor(kind).set(key, { buffer: nextBuf, capacity: spec.needed });
    return nextBuf;
  }

  #writePool(kind: GpuPoolBufferKind, key: string, data: ArrayBufferView): WebGpuBufferLike {
    const needed = alignBufferSize(data.byteLength);
    const existing = this.#poolFor(kind).get(key);
    if (Predicate.isNotUndefined(existing) && existing.capacity >= needed) {
      writeGpuBuffer(this.#device, existing.buffer, data);
      return existing.buffer;
    }
    const nextBuf = this.#allocAndStorePoolBuf(kind, key, { needed, existing });
    writeGpuBuffer(this.#device, nextBuf, data);
    return nextBuf;
  }

  public getPipeline(req: GpuPipelineRequest): Option.Option<CachedGpuPipeline> {
    const key = pipelineCacheKey(req);
    const cached = this.#pipelines.get(key);
    if (Predicate.isNotUndefined(cached)) {
      return Option.some(cached);
    }
    return compileMainGpuPipeline(this.#device, {
      key,
      req,
      onReady: (entry) => {
        this.#pipelines.set(key, entry);
      },
    });
  }

  public readonly getShadowPipeline = (req: GpuShadowPipelineRequest): CachedShadowPipeline =>
    this.#shadowPipes.getOrInsertComputed(shadowPipelineCacheKey(req), () =>
      compileShadowGpuPipeline(this.#device, req),
    );

  public getGeometryBuffers(geometry: BufferGeometry, cacheKey?: object): GpuGeomBuffers {
    const key = cacheKey ?? geometry;
    const cached = this.#geoms.get(key);
    if (Predicate.isNotUndefined(cached)) {
      cached.sync(geometry, (oldBuf, nextBuf) => {
        this.#replaceBuffer(oldBuf, nextBuf);
      });
      return cached;
    }
    const uploaded = uploadGpuGeometry(this.#device, geometry);
    for (const buf of uploaded.buffers) {
      this.#liveBuffers.add(buf);
    }
    this.#geoms.set(key, uploaded.entry);
    return uploaded.entry;
  }

  #destroyTrackedTex(entry: TrackedGpuTex, input: TextureInput): void {
    if (!entry.isDestroyed()) {
      entry.markDestroyed();
      if (this.#liveTextures.delete(entry.texture)) {
        entry.texture.destroy();
      }
    }
    this.#texMap.delete(input);
    if (this.#texById.get(entry.id) === entry.texture) {
      this.#texById.delete(entry.id);
    }
  }

  #initHandleTracking(entry: TrackedGpuTex, input: TextureInput): void {
    if (!isTextureHandle(input)) {
      return;
    }
    finishTexHandleUpdate(input);
    entry.setVersion(input.version);
    hookDisposeOnce(this.#hooked, input, () => {
      this.#destroyTrackedTex(entry, input);
    });
  }

  #makeTexture(input: TextureInput, minMipLevels: number | undefined): CreatedGpuTexture {
    const made = createGpuTextureWithMeta(this.#device, input, {
      minMipLevels,
      ...this.#copyFormat(input),
    });
    this.#liveTextures.add(made.texture);
    return made;
  }

  #copyFormat(input: TextureInput): Readonly<{ format?: WebGpuTextureFormat }> {
    const format = this.#copyFormats.get(input);
    if (Predicate.isUndefined(format)) {
      return {};
    }
    return { format };
  }

  #createTrackedTex(input: TextureInput, desc: TextureDescriptor, minMips?: number): TrackedGpuTex {
    const meta = borrowGpuTexture(this.#device, input).pipe(
      Option.getOrElse(() => this.#makeTexture(input, minMips)),
    );
    const entry = makeTrackedGpuTex(meta, desc, NOTHING);
    this.#texMap.set(input, entry);
    this.#texById.set(desc.id, meta.texture);
    this.#initHandleTracking(entry, input);
    return entry;
  }

  #syncHandlePayload(
    entry: TrackedGpuTex,
    handle: TextureHandleLike,
    desc: TextureDescriptor,
  ): void {
    if (handle.kind === "array" && handle.layerUpdates.size > NO_ITEMS) {
      uploadGpuTextureData(this.#device, entry.texture, {
        desc,
        input: handle,
        mipLevelCount: entry.mipLevelCount,
        layers: handle.layerUpdates,
      });
    } else if (handle.version !== entry.getVersion() || handle.needsUpdate) {
      uploadGpuTextureData(this.#device, entry.texture, {
        desc,
        input: handle,
        mipLevelCount: entry.mipLevelCount,
      });
    } else {
      return;
    }
    finishTexHandleUpdate(handle);
    entry.setVersion(handle.version);
  }

  #syncExistingOrRecreate(
    existing: TrackedGpuTex,
    spec: Readonly<{ input: TextureInput; desc: TextureDescriptor; minMips: number | undefined }>,
  ): WebGpuTextureLike {
    const depth = textureDepthLayers(spec.desc);
    const desiredMips = resolveGpuMipCount(spec.desc, spec.input, spec.minMips);
    if (
      isLentAnew(existing, spec.input) ||
      needsGpuTexRecreate(existing, spec.desc, { depth, desiredMips })
    ) {
      this.#destroyTrackedTex(existing, spec.input);
      return this.#createTrackedTex(spec.input, spec.desc, spec.minMips).texture;
    }
    if (isTextureHandle(spec.input)) {
      this.#syncHandlePayload(existing, spec.input, spec.desc);
    }
    return existing.texture;
  }

  #resolveUncachedTex(
    input: TextureInput,
    desc: TextureDescriptor,
    minMips: number | undefined,
  ): WebGpuTextureLike {
    const rtTex = this.#rtStore.getRtTextureById(desc.id);
    if (Predicate.isNotUndefined(rtTex)) {
      return rtTex;
    }
    const byId = this.#texById.get(desc.id);
    if (Predicate.isNotUndefined(byId) && !isTextureHandle(input)) {
      return byId;
    }
    return this.#createTrackedTex(input, desc, minMips).texture;
  }

  #ensureTexture(input: TextureInput, minMips?: number): WebGpuTextureLike {
    const existing = this.#texMap.get(input);
    if (isTextureHandle(input) && input.disposed) {
      if (Predicate.isNotUndefined(existing)) {
        this.#destroyTrackedTex(existing, input);
      }
      return this.getWhiteTexture();
    }
    const desc = normalizeTextureInput(input);
    if (Predicate.isNotUndefined(existing) && !existing.isDestroyed()) {
      return this.#syncExistingOrRecreate(existing, { input, desc, minMips });
    }
    return this.#resolveUncachedTex(input, desc, minMips);
  }

  public readonly initTexture = (input: TextureInput): WebGpuTextureLike =>
    this.#ensureTexture(input);

  public readonly getTexture = (input: TextureInput): WebGpuTextureLike =>
    this.#ensureTexture(input);

  public readonly ensureFrameCopy = (
    input: FrameCopyTexture,
    format: WebGpuTextureFormat,
  ): FrameCopySlot => {
    const existing = this.#texMap.get(input);
    if (Predicate.isNotUndefined(existing) && this.#copyFormats.get(input) !== format) {
      this.#destroyTrackedTex(existing, input);
    }
    this.#copyFormats.set(input, format);
    const texture = this.#ensureTexture(input);
    const { width, height } = input;
    const { mipLevelCount = WHOLE } = this.#texMap.get(input) ?? {};
    return { texture, width, height, mipLevelCount };
  };

  public readonly uploadTextureRegion = (
    input: TextureInput,
    region: TextureRegionUpload,
  ): void => {
    const mipLevel = Math.max(NOTHING, Math.trunc(region.mipLevel ?? NOTHING));
    writeGpuTextureRegion(this.#device, this.#ensureTexture(input, mipLevel + STEP), region);
  };

  public readonly getWhiteTexture = (): WebGpuTextureLike => this.getFallbackTexture("2d");

  public readonly getFallbackTexture = (kind: GpuUserTextureKind): WebGpuTextureLike =>
    this.#fallbacks.getOrInsertComputed(kind, () => {
      const tex = createFallbackTextureByKind(this.#device, kind);
      this.#liveTextures.add(tex);
      return tex;
    });

  public readonly getBuiltinSampler = (kind: BuiltinGpuSamplerKind): object =>
    this.#samplers.getOrInsertComputed(`__${kind}__`, () =>
      createBuiltinGpuSampler(this.#device, kind),
    );

  public getSampler(desc?: TextureDescriptor): object {
    if (Predicate.isUndefined(desc)) {
      return this.getBuiltinSampler("default");
    }
    return this.#samplers.getOrInsertComputed(samplerCacheKey(desc), () =>
      createGpuSamplerForDescriptor(this.#device, desc),
    );
  }

  public readonly writeUniform = (key: string, data: ArrayBufferView): WebGpuBufferLike =>
    this.#writePool("uniform", key, data);

  public readonly writeInstanceBuffer = (key: string, data: Float32Array): WebGpuBufferLike =>
    this.#writePool("instance", key, data);

  public readonly ensureTargets = (
    width: number,
    height: number,
    format: WebGpuTextureFormat,
  ): GpuRenderTargets => this.#rtStore.ensureTargets(width, height, format);

  public readonly ensureRenderTarget = (rt: RenderTargetHandle): GpuCustomRenderTarget =>
    this.#rtStore.ensureRenderTarget(rt);

  public readonly ensureViewportCopyTexture = (
    kind: ViewportTextureKind,
    spec: Readonly<{ width: number; height: number; format: WebGpuTextureFormat }>,
  ): WebGpuTextureLike => this.#rtStore.ensureViewportCopyTexture(kind, spec);

  public readonly getViewportTexture = (
    kind: ViewportTextureKind,
  ): Option.Option<WebGpuTextureLike> => this.#rtStore.getViewportTexture(kind);

  public readonly setViewportTexture = (
    kind: ViewportTextureKind,
    texture: Option.Option<WebGpuTextureLike>,
  ): void => {
    this.#rtStore.setViewportTexture(kind, texture);
  };

  #clearCaches(): void {
    for (const col of [
      this.#liveBuffers,
      this.#liveTextures,
      this.#uniforms,
      this.#instBufs,
      this.#fallbacks,
      this.#pipelines,
      this.#shadowPipes,
      this.#computePipes,
      this.#texById,
      this.#samplers,
    ]) {
      col.clear();
    }
  }

  public dispose(): void {
    destroyAll(this.#liveBuffers);
    destroyAll(this.#liveTextures);
    this.#rtStore.dispose();
    this.#clearCaches();
  }
}

export const createWebGpuTracker = (
  device: WebGpuDeviceLike,
  depthFormat: WebGpuTextureFormat = "depth24plus",
): WebGpuResourceTracker => new GpuResourcePool(device, depthFormat);
