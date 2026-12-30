import { ONE, ZERO } from "@effect-three/core/numbers";
import { Option, Predicate } from "effect";

import type { RenderTargetHandle, TextureDescriptor, TextureHandleLike } from "#/types.ts";

import { matchesCachedViewportSpec } from "./flag-bits.ts";
import { combineFlags } from "./scene-types.ts";
import type {
  ViewportTextureKind,
  WebGpuDeviceLike,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "./scene-types.ts";
import {
  buildCustomGpuRt,
  createColorAndDepthTextures,
  makeDisposedRtStub,
} from "./webgpu-acquire.ts";
import type { GpuCustomRenderTarget, GpuRenderTargets } from "./webgpu-acquire.ts";
import { GPU_TEX_BINDING, GPU_TEX_COPY_DST } from "./webgpu-pack.ts";

export { createFallbackTextureByKind, createGpuSamplerForDescriptor } from "./webgpu-acquire.ts";
export type {
  ComputePipelineStore,
  GpuCustomRenderTarget,
  GpuRenderTargets,
} from "./webgpu-acquire.ts";

/** @hime5 effect-three.renderer.webgpu-rt-store.builtin-sampler-kind */
export type BuiltinGpuSamplerKind = "default" | "shadow" | "nearest";

export const samplerCacheKey = (desc: TextureDescriptor): string =>
  `${desc.wrapS}:${desc.wrapT}:${desc.wrapR}:${desc.minFilter}:${desc.magFilter}:${String(desc.anisotropy)}:${desc.format}:${Option.getOrElse(desc.compareFunction, () => "none")}`;

export const createBuiltinGpuSampler = (
  device: WebGpuDeviceLike,
  kind: BuiltinGpuSamplerKind,
): object => {
  if (kind === "shadow") {
    return device.createSampler({
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge",
      magFilter: "linear",
      minFilter: "linear",
      compare: "less-equal",
    });
  }
  if (kind === "nearest") {
    return device.createSampler({
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge",
      magFilter: "nearest",
      minFilter: "nearest",
      mipmapFilter: "nearest",
    });
  }
  return device.createSampler({
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
    magFilter: "linear",
    minFilter: "linear",
  });
};

export const hookDisposeOnce = (
  hooked: Readonly<{ has: (obj: object) => boolean; add: (obj: object) => unknown }>,
  target: object & Readonly<{ dispose: () => void }>,
  onDispose: () => void,
): void => {
  if (hooked.has(target) || !Object.isExtensible(target)) {
    return;
  }
  hooked.add(target);
  const prev = target.dispose.bind(target);
  Object.defineProperty(target, "dispose", {
    configurable: true,
    writable: true,
    value: (): void => {
      prev();
      onDispose();
    },
  });
};

export const finishTexHandleUpdate = (handle: TextureHandleLike): void => {
  if (handle.kind === "array") {
    handle.clearLayerUpdates();
    handle.triggerUpdate();
    return;
  }
  handle.needsUpdate = false;
};

export const destroyAll = (items: Iterable<Readonly<{ destroy: () => void }>>): void => {
  for (const item of items) {
    item.destroy();
  }
};

/** @hime5 effect-three.renderer.webgpu-rt-store.hooks */
export interface WebGpuRtStoreHooks {
  readonly onBindTexId: (key: string, tex: WebGpuTextureLike) => void;
  readonly onUnbindTexId: (key: string, tex: WebGpuTextureLike) => void;
  readonly onHookDispose: (rt: RenderTargetHandle, onDispose: () => void) => void;
}

/** @hime5 effect-three.renderer.webgpu-rt-store.viewport-copy */
interface CachedViewportGpuTex {
  readonly width: number;
  readonly height: number;
  readonly format: WebGpuTextureFormat;
  readonly texture: WebGpuTextureLike;
}

/** @hime5 effect-three.renderer.webgpu-rt-store.handle */
export interface WebGpuRtStore {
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
  readonly getRtTextureById: (id: string) => WebGpuTextureLike | undefined;
  readonly getViewportTexture: (kind: ViewportTextureKind) => Option.Option<WebGpuTextureLike>;
  readonly setViewportTextures: (
    color: Option.Option<WebGpuTextureLike>,
    depth: Option.Option<WebGpuTextureLike>,
  ) => void;
  readonly dispose: () => void;
}

class GpuRtStoreImpl implements WebGpuRtStore {
  readonly #device: WebGpuDeviceLike;
  readonly #hooks: WebGpuRtStoreHooks;
  readonly #customRts = new Map<string, GpuCustomRenderTarget>();
  readonly #rtTexById = new Map<string, WebGpuTextureLike>();
  #targets: Option.Option<GpuRenderTargets> = Option.none();
  #viewportColorCopy: Option.Option<CachedViewportGpuTex> = Option.none();
  #viewportDepthCopy: Option.Option<CachedViewportGpuTex> = Option.none();
  #viewportColor: Option.Option<WebGpuTextureLike> = Option.none();
  #viewportDepth: Option.Option<WebGpuTextureLike> = Option.none();

  public constructor(device: WebGpuDeviceLike, hooks: WebGpuRtStoreHooks) {
    this.#device = device;
    this.#hooks = hooks;
  }

  #bindId(key: string, tex: WebGpuTextureLike): void {
    this.#rtTexById.set(key, tex);
    this.#hooks.onBindTexId(key, tex);
  }

  #registerColorIds(rt: RenderTargetHandle, entry: GpuCustomRenderTarget): void {
    const first = entry.colorTextures[ZERO];
    if (Predicate.isNotUndefined(first)) {
      this.#bindId(rt.id, first);
      this.#bindId(`${rt.id}-color`, first);
    }
    for (let idx = ZERO; idx < rt.attachments.length; idx += ONE) {
      const att = rt.attachments[idx];
      const tex = entry.colorTextures[idx];
      if (Predicate.isNotUndefined(att) && Predicate.isNotUndefined(tex)) {
        this.#bindId(`${rt.id}-${att.name}`, tex);
      }
    }
  }

  #registerRt(rt: RenderTargetHandle, entry: GpuCustomRenderTarget): void {
    this.#registerColorIds(rt, entry);
    if (Option.isSome(entry.depthTexture)) {
      this.#bindId(`${rt.id}-depth`, entry.depthTexture.value);
      if (Option.isSome(rt.depthTexture)) {
        this.#bindId(rt.depthTexture.value.id, entry.depthTexture.value);
      }
    }
  }

  #clearRtTexIds(existing: GpuCustomRenderTarget): void {
    for (const key of existing.registeredIds) {
      const mapped = this.#rtTexById.get(key);
      if (Predicate.isNotUndefined(mapped)) {
        const isCol = existing.colorTextures.includes(mapped);
        const isDep =
          Option.isSome(existing.depthTexture) && mapped === existing.depthTexture.value;
        if (isCol || isDep) {
          this.#rtTexById.delete(key);
          this.#hooks.onUnbindTexId(key, mapped);
        }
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
    this.#hooks.onHookDispose(rt, () => {
      this.#releaseRenderTarget(rt.id);
    });
    return created;
  }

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

  #getViewportCopySlot(kind: ViewportTextureKind): Option.Option<CachedViewportGpuTex> {
    if (kind === "depth") {
      return this.#viewportDepthCopy;
    }
    return this.#viewportColorCopy;
  }

  #setViewportCopySlot(
    kind: ViewportTextureKind,
    entry: Option.Option<CachedViewportGpuTex>,
  ): void {
    if (kind === "depth") {
      this.#viewportDepthCopy = entry;
      return;
    }
    this.#viewportColorCopy = entry;
  }

  public ensureViewportCopyTexture(
    kind: ViewportTextureKind,
    spec: Readonly<{ width: number; height: number; format: WebGpuTextureFormat }>,
  ): WebGpuTextureLike {
    const current = this.#getViewportCopySlot(kind);
    if (matchesCachedViewportSpec(current, spec) && Option.isSome(current)) {
      return current.value.texture;
    }
    if (Option.isSome(current)) {
      current.value.texture.destroy();
    }
    const texture = this.#device.createTexture({
      size: { width: spec.width, height: spec.height, depthOrArrayLayers: ONE },
      format: spec.format,
      usage: combineFlags([GPU_TEX_COPY_DST, GPU_TEX_BINDING]),
    });
    this.#setViewportCopySlot(kind, Option.some({ ...spec, texture }));
    return texture;
  }

  public getRtTextureById(id: string): WebGpuTextureLike | undefined {
    return this.#rtTexById.get(id);
  }

  public getViewportTexture(kind: ViewportTextureKind): Option.Option<WebGpuTextureLike> {
    if (kind === "depth") {
      return this.#viewportDepth;
    }
    return this.#viewportColor;
  }

  public setViewportTextures(
    color: Option.Option<WebGpuTextureLike>,
    depth: Option.Option<WebGpuTextureLike>,
  ): void {
    this.#viewportColor = color;
    this.#viewportDepth = depth;
  }

  #disposeViewportCopies(): void {
    if (Option.isSome(this.#viewportColorCopy)) {
      this.#viewportColorCopy.value.texture.destroy();
      this.#viewportColorCopy = Option.none();
    }
    if (Option.isSome(this.#viewportDepthCopy)) {
      this.#viewportDepthCopy.value.texture.destroy();
      this.#viewportDepthCopy = Option.none();
    }
    this.#viewportColor = Option.none();
    this.#viewportDepth = Option.none();
  }

  public dispose(): void {
    destroyAll(this.#customRts.values());
    if (Option.isSome(this.#targets)) {
      this.#targets.value.colorTexture.destroy();
      this.#targets.value.depthTexture.destroy();
      this.#targets = Option.none();
    }
    this.#disposeViewportCopies();
    this.#customRts.clear();
    this.#rtTexById.clear();
  }
}

export const createWebGpuRtStore = (
  device: WebGpuDeviceLike,
  hooks: WebGpuRtStoreHooks,
): WebGpuRtStore => new GpuRtStoreImpl(device, hooks);
