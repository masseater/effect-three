import { ONE, ZERO } from "@effect-three/core/numbers";
import { Option, Predicate } from "effect";

import type {
  BufferGeometry,
  RenderTargetHandle,
  TextureDescriptor,
  TextureHandleLike,
  TextureInput,
  TextureRegionUpload,
} from "#/types.ts";

import { isTextureHandle, normalizeTextureInput } from "./backend-shared.ts";
import type {
  WebGpuBufferLike,
  WebGpuDeviceLike,
  WebGpuPipelineLike,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "./scene-types.ts";
import {
  buildCustomGpuRt,
  createColorAndDepthTextures,
  createFallbackTextureByKind,
  createGpuSamplerForDescriptor,
  makeDisposedRtStub,
} from "./webgpu-acquire.ts";
import type {
  ComputePipelineStore,
  GpuCustomRenderTarget,
  GpuRenderTargets,
} from "./webgpu-acquire.ts";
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
  createBuiltinGpuSampler,
  destroyAll,
  finishTexHandleUpdate,
  hookDisposeOnce,
  pipelineCacheKey,
  samplerCacheKey,
  shadowPipelineCacheKey,
} from "./webgpu-pipelines.ts";
import type {
  BuiltinGpuSamplerKind,
  CachedGpuPipeline,
  CachedShadowPipeline,
  GpuPipelineRequest,
  GpuShadowPipelineRequest,
  GpuUserTextureKind,
} from "./webgpu-pipelines.ts";
import {
  createGpuTextureWithMeta,
  resolveGpuMipCount,
  textureDepthLayers,
  uploadGpuTextureData,
  uploadGpuTextureLayers,
  writeGpuTextureRegion,
} from "./webgpu-textures.ts";

/** @hime5 effect-three.renderer.webgpu-res.sized-buf */
interface SizedGpuBuf {
  readonly buffer: WebGpuBufferLike;
  readonly capacity: number;
}

/** @hime5 effect-three.renderer.webgpu-res.tracker */
export interface WebGpuResourceTracker {
  readonly computePipelines: ComputePipelineStore;
  readonly getPipeline: (req: GpuPipelineRequest) => Option.Option<CachedGpuPipeline>;
  readonly getShadowPipeline: (req: GpuShadowPipelineRequest) => CachedShadowPipeline;
  readonly getGeometryBuffers: (geometry: BufferGeometry, cacheKey?: object) => GpuGeomBuffers;
  readonly getTexture: (input: TextureInput) => WebGpuTextureLike;
  readonly initTexture: (input: TextureInput) => WebGpuTextureLike;
  readonly uploadTextureRegion: (input: TextureInput, region: TextureRegionUpload) => void;
  readonly getWhiteTexture: () => WebGpuTextureLike;
  readonly getFallbackTexture: (kind: GpuUserTextureKind) => WebGpuTextureLike;
  readonly getSampler: (desc?: TextureDescriptor) => object;
  readonly getBuiltinSampler: (kind: BuiltinGpuSamplerKind) => object;
  readonly writeUniform: (key: string, data: ArrayBufferView) => WebGpuBufferLike;
  readonly writeInstanceBuffer: (key: string, data: Float32Array) => WebGpuBufferLike;
  readonly markShadowRendered: (id: string) => void;
  readonly isShadowRendered: (id: string) => boolean;
  readonly ensureTargets: (
    width: number,
    height: number,
    format: WebGpuTextureFormat,
  ) => GpuRenderTargets;
  readonly ensureRenderTarget: (rt: RenderTargetHandle) => GpuCustomRenderTarget;
  readonly dispose: () => void;
}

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
  readonly #samplers = new Map<string, object>();
  readonly #fallbacks = new Map<string, WebGpuTextureLike>();
  readonly #customRts = new Map<string, GpuCustomRenderTarget>();
  readonly #renderedShadows = new Set<string>();
  readonly #hooked = new WeakSet<object>();
  readonly #uniforms = new Map<string, SizedGpuBuf>();
  readonly #instBufs = new Map<string, SizedGpuBuf>();
  #targets: Option.Option<GpuRenderTargets> = Option.none();

  public constructor(device: WebGpuDeviceLike) {
    this.#device = device;
    this.computePipelines = {
      get: (key: string): WebGpuPipelineLike | undefined => this.#computePipes.get(key),
      set: (key: string, pipe: WebGpuPipelineLike): void => {
        this.#computePipes.set(key, pipe);
      },
    };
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
      entry.texture.destroy();
      this.#liveTextures.delete(entry.texture);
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

  #createTrackedTex(input: TextureInput, desc: TextureDescriptor, minMips?: number): TrackedGpuTex {
    const meta = createGpuTextureWithMeta(this.#device, input, minMips);
    this.#liveTextures.add(meta.texture);
    const entry = makeTrackedGpuTex(meta, desc, ZERO);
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
    if (handle.kind === "array" && handle.layerUpdates.size > ZERO) {
      uploadGpuTextureLayers(this.#device, entry.texture, {
        desc,
        width: entry.width,
        height: entry.height,
        depth: entry.depth,
        mipLevelCount: entry.mipLevelCount,
        layers: handle.layerUpdates,
      });
    } else if (handle.version !== entry.getVersion() || handle.needsUpdate) {
      uploadGpuTextureData(this.#device, entry.texture, {
        desc,
        input: handle,
        width: entry.width,
        height: entry.height,
        depthOrArrayLayers: entry.depth,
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
    if (needsGpuTexRecreate(existing, spec.desc, { depth, desiredMips })) {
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

  public readonly uploadTextureRegion = (
    input: TextureInput,
    region: TextureRegionUpload,
  ): void => {
    const mipLevel = Math.max(ZERO, Math.trunc(region.mipLevel ?? ZERO));
    writeGpuTextureRegion(this.#device, this.#ensureTexture(input, mipLevel + ONE), region);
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

  public readonly markShadowRendered = (id: string): void => {
    this.#renderedShadows.add(id);
  };

  public readonly isShadowRendered = (id: string): boolean => this.#renderedShadows.has(id);

  public ensureTargets(
    width: number,
    height: number,
    format: WebGpuTextureFormat,
  ): GpuRenderTargets {
    if (
      Option.isSome(this.#targets) &&
      this.#targets.value.width === width &&
      this.#targets.value.height === height &&
      this.#targets.value.format === format
    ) {
      return this.#targets.value;
    }
    if (Option.isSome(this.#targets)) {
      this.#targets.value.colorTexture.destroy();
      this.#targets.value.depthTexture.destroy();
    }
    const created = createColorAndDepthTextures(this.#device, { width, height, format });
    this.#targets = Option.some(created);
    return created;
  }

  #registerRtColor(rt: RenderTargetHandle, entry: GpuCustomRenderTarget): void {
    const first = entry.colorTextures[ZERO];
    if (Predicate.isNotUndefined(first)) {
      this.#texById.set(rt.id, first);
      this.#texById.set(`${rt.id}-color`, first);
    }
    for (let idx = ZERO; idx < rt.attachments.length; idx += ONE) {
      const att = rt.attachments[idx];
      const tex = entry.colorTextures[idx];
      if (Predicate.isNotUndefined(att) && Predicate.isNotUndefined(tex)) {
        this.#texById.set(`${rt.id}-${att.name}`, tex);
      }
    }
  }

  #registerRt(rt: RenderTargetHandle, entry: GpuCustomRenderTarget): void {
    this.#registerRtColor(rt, entry);
    if (Option.isSome(entry.depthTexture)) {
      this.#texById.set(`${rt.id}-depth`, entry.depthTexture.value);
      if (Option.isSome(rt.depthTexture)) {
        this.#texById.set(rt.depthTexture.value.id, entry.depthTexture.value);
      }
    }
  }

  #clearRtTexIds(existing: GpuCustomRenderTarget): void {
    for (const key of existing.registeredIds) {
      const mapped = this.#texById.get(key);
      const isCol = Predicate.isNotUndefined(mapped) && existing.colorTextures.includes(mapped);
      const isDep = Option.isSome(existing.depthTexture) && mapped === existing.depthTexture.value;
      if (isCol || isDep) {
        this.#texById.delete(key);
      }
    }
  }

  #releaseRenderTarget(id: string): void {
    const existing = this.#customRts.get(id);
    if (Predicate.isUndefined(existing)) {
      return;
    }
    this.#clearRtTexIds(existing);
    existing.destroy();
    this.#customRts.delete(id);
  }

  #createAndRegisterRt(rt: RenderTargetHandle): GpuCustomRenderTarget {
    this.#releaseRenderTarget(rt.id);
    const created = buildCustomGpuRt(this.#device, rt);
    this.#registerRt(rt, created);
    this.#customRts.set(rt.id, created);
    hookDisposeOnce(this.#hooked, rt, () => {
      this.#releaseRenderTarget(rt.id);
    });
    return created;
  }

  public ensureRenderTarget(rt: RenderTargetHandle): GpuCustomRenderTarget {
    if (rt.disposed) {
      this.#releaseRenderTarget(rt.id);
      return makeDisposedRtStub(rt);
    }
    const existing = this.#customRts.get(rt.id);
    if (
      Predicate.isNotUndefined(existing) &&
      !existing.isDestroyed() &&
      existing.version === rt.version &&
      existing.width === rt.width &&
      existing.height === rt.height
    ) {
      return existing;
    }
    return this.#createAndRegisterRt(rt);
  }

  #clearCaches(): void {
    for (const col of [
      this.#liveBuffers,
      this.#liveTextures,
      this.#customRts,
      this.#uniforms,
      this.#instBufs,
      this.#fallbacks,
      this.#pipelines,
      this.#shadowPipes,
      this.#computePipes,
      this.#texById,
      this.#samplers,
      this.#renderedShadows,
    ]) {
      col.clear();
    }
  }

  public dispose(): void {
    destroyAll(this.#liveBuffers);
    destroyAll(this.#liveTextures);
    destroyAll(this.#customRts.values());
    if (Option.isSome(this.#targets)) {
      this.#targets.value.colorTexture.destroy();
      this.#targets.value.depthTexture.destroy();
      this.#targets = Option.none();
    }
    this.#clearCaches();
  }
}

export const createWebGpuTracker = (device: WebGpuDeviceLike): WebGpuResourceTracker =>
  new GpuResourcePool(device);
export type {
  CachedGpuPipeline,
  GpuPipelineRequest,
  GpuUserTextureKind,
} from "./webgpu-pipelines.ts";
