import { STEP, WHOLE, X_OFFSET } from "@effect-three/numbers";
import { Option, Predicate } from "effect";

import { combineFlags, matchesCachedViewportSpec } from "#/renderer/flag-bits.ts";
import type {
  WebGpuDeviceLike,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "#/renderer/scene-input/index.ts";
import { targetOwner } from "#/renderer/targets/index.ts";
import type { ViewportTextureKind } from "#/renderer/viewport-textures.ts";
import { isMippedKind } from "#/renderer/viewport-textures.ts";
import type { RenderTargetHandle, TextureDescriptor, TextureHandleLike } from "#/types.ts";

import { BLIT_FORMATS } from "./webgpu-mip-blit.ts";
import {
  buildCustomGpuRt,
  createColorAndDepthTextures,
  makeDisposedRtStub,
  placeGpuRt,
} from "./webgpu-render-targets.ts";
import type { GpuCustomRenderTarget, GpuRenderTargets } from "./webgpu-render-targets.ts";
import {
  GPU_TEX_BINDING,
  GPU_TEX_COPY_DST,
  GPU_TEX_RENDER_ATTACHMENT,
} from "./webgpu-texture-usage.ts";

export { createFallbackTextureByKind, createGpuSamplerForDescriptor } from "./webgpu-samplers.ts";
export type { ComputePipelineStore } from "./webgpu-ops.ts";
export type { GpuCustomRenderTarget, GpuRenderTargets } from "./webgpu-render-targets.ts";
export type { ViewportTextureKind } from "#/renderer/viewport-textures.ts";

/** @hime5 effect-three.renderer.webgpu-rt-store.builtin-sampler-kind */
export type BuiltinGpuSamplerKind = "default" | "nearest";

export const samplerCacheKey = (desc: TextureDescriptor): string =>
  `${desc.wrapS}:${desc.wrapT}:${desc.wrapR}:${desc.minFilter}:${desc.magFilter}:${String(desc.anisotropy)}:${desc.format}:${Option.getOrElse(desc.compareFunction, () => "none")}`;

export const createBuiltinGpuSampler = (
  device: WebGpuDeviceLike,
  kind: BuiltinGpuSamplerKind,
): object => {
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

export const hookDisposeOnce = <TTarget extends object & Readonly<{ dispose: () => void }>>(
  hooked: Readonly<{ has: (obj: object) => boolean; add: (obj: object) => unknown }>,
  target: TTarget,
  onDispose: () => void,
): TTarget => {
  if (hooked.has(target) || !Object.isExtensible(target)) {
    return target;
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
  return target;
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
  readonly depthFormat: WebGpuTextureFormat;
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
  readonly setViewportTexture: (
    kind: ViewportTextureKind,
    texture: Option.Option<WebGpuTextureLike>,
  ) => void;
  readonly dispose: () => void;
}

const viewportUsage = (kind: ViewportTextureKind): number => {
  if (isMippedKind(kind)) {
    return combineFlags([GPU_TEX_COPY_DST, GPU_TEX_BINDING, GPU_TEX_RENDER_ATTACHMENT]);
  }
  return combineFlags([GPU_TEX_COPY_DST, GPU_TEX_BINDING]);
};

export const viewportMipCount = (
  kind: ViewportTextureKind,
  {
    width,
    height,
    format,
  }: Readonly<{ width: number; height: number; format: WebGpuTextureFormat }>,
): number => {
  if (!isMippedKind(kind) || !BLIT_FORMATS.has(format)) {
    return WHOLE;
  }
  return Math.floor(Math.log2(Math.max(width, height))) + WHOLE;
};

class GpuRtStoreImpl implements WebGpuRtStore {
  readonly #device: WebGpuDeviceLike;
  readonly #hooks: WebGpuRtStoreHooks;
  readonly #customRts = new Map<string, GpuCustomRenderTarget>();
  readonly #rtTexById = new Map<string, WebGpuTextureLike>();
  #targets: Option.Option<GpuRenderTargets> = Option.none();
  readonly #viewportCopies = new Map<string, CachedViewportGpuTex>();
  readonly #viewportTextures = new Map<ViewportTextureKind, WebGpuTextureLike>();

  public constructor(device: WebGpuDeviceLike, hooks: WebGpuRtStoreHooks) {
    this.#device = device;
    this.#hooks = hooks;
  }

  #bindId(key: string, tex: WebGpuTextureLike): void {
    this.#rtTexById.set(key, tex);
    this.#hooks.onBindTexId(key, tex);
  }

  #registerColorIds(rt: RenderTargetHandle, entry: GpuCustomRenderTarget): void {
    const first = entry.colorTextures[X_OFFSET];
    if (Predicate.isNotUndefined(first)) {
      this.#bindId(rt.id, first);
      this.#bindId(`${rt.id}-color`, first);
    }
    for (let idx = 0; idx < rt.attachments.length; idx += STEP) {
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
    const created = createColorAndDepthTextures(this.#device, {
      width,
      height,
      format,
      depthFormat: this.#hooks.depthFormat,
    });
    this.#targets = Option.some(created);
    return created;
  }

  public ensureRenderTarget(rt: RenderTargetHandle): GpuCustomRenderTarget {
    if (rt.disposed) {
      this.#releaseRenderTarget(rt.id);
      return makeDisposedRtStub(rt);
    }
    return placeGpuRt(rt, this.#ensureOwner(targetOwner(rt)));
  }

  #ensureOwner(rt: RenderTargetHandle): GpuCustomRenderTarget {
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

  public ensureViewportCopyTexture(
    kind: ViewportTextureKind,
    spec: Readonly<{ width: number; height: number; format: WebGpuTextureFormat }>,
  ): WebGpuTextureLike {
    const key = `${kind}:${spec.format}`;
    const current = Option.fromUndefinedOr(this.#viewportCopies.get(key));
    if (matchesCachedViewportSpec(current, spec) && Option.isSome(current)) {
      return current.value.texture;
    }
    if (Option.isSome(current)) {
      current.value.texture.destroy();
    }
    const texture = this.#device.createTexture({
      size: { width: spec.width, height: spec.height, depthOrArrayLayers: 1 },
      format: spec.format,
      mipLevelCount: viewportMipCount(kind, spec),
      usage: viewportUsage(kind),
    });
    this.#viewportCopies.set(key, { ...spec, texture });
    return texture;
  }

  public getRtTextureById(id: string): WebGpuTextureLike | undefined {
    return this.#rtTexById.get(id);
  }

  public getViewportTexture(kind: ViewportTextureKind): Option.Option<WebGpuTextureLike> {
    return Option.fromUndefinedOr(this.#viewportTextures.get(kind));
  }

  public setViewportTexture(
    kind: ViewportTextureKind,
    texture: Option.Option<WebGpuTextureLike>,
  ): void {
    if (Option.isNone(texture)) {
      this.#viewportTextures.delete(kind);
      return;
    }
    this.#viewportTextures.set(kind, texture.value);
  }

  #disposeViewportCopies(): void {
    for (const copy of this.#viewportCopies.values()) {
      copy.texture.destroy();
    }
    this.#viewportCopies.clear();
    this.#viewportTextures.clear();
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
