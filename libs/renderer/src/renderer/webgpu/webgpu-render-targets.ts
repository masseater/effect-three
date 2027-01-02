import { NO_ITEMS } from "@effect-three/numbers";
import { Function as EffFunction, Option } from "effect";

import { combineFlags } from "#/renderer/flag-bits.ts";
import type {
  WebGpuDeviceLike,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "#/renderer/scene-input/index.ts";
import { DEPTH_FORMATS, resolveGpuTextureFormat } from "#/renderer/targets/index.ts";
import type { RenderTargetHandle } from "#/types.ts";

import {
  GPU_TEX_BINDING,
  GPU_TEX_COPY_SRC,
  GPU_TEX_RENDER_ATTACHMENT,
} from "./webgpu-texture-usage.ts";

/** @hime5 effect-three.renderer.webgpu-acquire.targets */
export interface GpuRenderTargets {
  readonly width: number;
  readonly height: number;
  readonly format: WebGpuTextureFormat;
  readonly colorTexture: WebGpuTextureLike;
  readonly depthTexture: WebGpuTextureLike;
}

/** @hime5 effect-three.renderer.webgpu-acquire.custom-rt */
export interface GpuCustomRenderTarget {
  readonly id: string;
  readonly version: number;
  readonly width: number;
  readonly height: number;
  readonly colorTextures: readonly WebGpuTextureLike[];
  readonly colorFormats: readonly WebGpuTextureFormat[];
  readonly depthTexture: Option.Option<WebGpuTextureLike>;
  readonly depthFormat: Option.Option<WebGpuTextureFormat>;
  readonly registeredIds: readonly string[];
  readonly isDestroyed: () => boolean;
  readonly destroy: () => void;
}

export const createColorAndDepthTextures = (
  device: WebGpuDeviceLike,
  spec: Readonly<{
    width: number;
    height: number;
    format: WebGpuTextureFormat;
    depthFormat: WebGpuTextureFormat;
  }>,
): GpuRenderTargets => ({
  width: spec.width,
  height: spec.height,
  format: spec.format,
  colorTexture: device.createTexture({
    size: { width: spec.width, height: spec.height, depthOrArrayLayers: 1 },
    format: spec.format,
    usage: combineFlags([GPU_TEX_RENDER_ATTACHMENT, GPU_TEX_COPY_SRC, GPU_TEX_BINDING]),
  }),
  depthTexture: device.createTexture({
    size: { width: spec.width, height: spec.height, depthOrArrayLayers: 1 },
    format: spec.depthFormat,
    usage: combineFlags([GPU_TEX_RENDER_ATTACHMENT, GPU_TEX_COPY_SRC, GPU_TEX_BINDING]),
  }),
});

const buildCustomRtDepth = (
  device: WebGpuDeviceLike,
  rt: RenderTargetHandle,
): Readonly<{
  depthTexture: Option.Option<WebGpuTextureLike>;
  depthFormat: Option.Option<WebGpuTextureFormat>;
}> => {
  if (Option.isNone(rt.depthTexture)) {
    return { depthTexture: Option.none(), depthFormat: Option.none() };
  }
  let fmt: WebGpuTextureFormat = "depth24plus";
  if (DEPTH_FORMATS.has(rt.depthTexture.value.format)) {
    fmt = resolveGpuTextureFormat(rt.depthTexture.value.format);
  }
  return {
    depthFormat: Option.some(fmt),
    depthTexture: Option.some(
      device.createTexture({
        size: {
          width: rt.width,
          height: rt.height,
          depthOrArrayLayers: rt.depthTexture.value.depth,
        },
        format: fmt,
        usage: combineFlags([GPU_TEX_RENDER_ATTACHMENT, GPU_TEX_COPY_SRC, GPU_TEX_BINDING]),
      }),
    ),
  };
};

const collectRtRegisteredIds = (
  rt: RenderTargetHandle,
  hasColor: boolean,
  hasDepth: boolean,
): readonly string[] => {
  const keys: string[] = [];
  if (hasColor) {
    keys.push(rt.id, `${rt.id}-color`);
  }
  for (const att of rt.attachments) {
    keys.push(`${rt.id}-${att.name}`);
  }
  if (hasDepth) {
    keys.push(`${rt.id}-depth`);
    if (Option.isSome(rt.depthTexture) && rt.depthTexture.value.id !== `${rt.id}-depth`) {
      keys.push(rt.depthTexture.value.id);
    }
  }
  return keys;
};

export const buildCustomGpuRt = (
  device: WebGpuDeviceLike,
  rt: RenderTargetHandle,
): GpuCustomRenderTarget => {
  const colorTextures: WebGpuTextureLike[] = [];
  const colorFormats: WebGpuTextureFormat[] = [];
  for (const att of rt.attachments) {
    const fmt = resolveGpuTextureFormat(att.format);
    colorFormats.push(fmt);
    colorTextures.push(
      device.createTexture({
        size: { width: rt.width, height: rt.height, depthOrArrayLayers: 1 },
        format: fmt,
        usage: combineFlags([GPU_TEX_RENDER_ATTACHMENT, GPU_TEX_COPY_SRC, GPU_TEX_BINDING]),
      }),
    );
  }
  const depth = buildCustomRtDepth(device, rt);
  let destroyed = false;
  return {
    id: rt.id,
    version: rt.version,
    width: rt.width,
    height: rt.height,
    colorTextures,
    colorFormats,
    depthTexture: depth.depthTexture,
    depthFormat: depth.depthFormat,
    registeredIds: collectRtRegisteredIds(
      rt,
      colorTextures.length > NO_ITEMS,
      Option.isSome(depth.depthTexture),
    ),
    isDestroyed: (): boolean => destroyed,
    destroy: (): void => {
      if (destroyed) {
        return;
      }
      destroyed = true;
      for (const tex of colorTextures) {
        tex.destroy();
      }
      if (Option.isSome(depth.depthTexture)) {
        depth.depthTexture.value.destroy();
      }
    },
  };
};

export const makeDisposedRtStub = (rt: RenderTargetHandle): GpuCustomRenderTarget => ({
  id: rt.id,
  version: rt.version,
  width: rt.width,
  height: rt.height,
  colorTextures: [],
  colorFormats: [],
  depthTexture: Option.none(),
  depthFormat: Option.none(),
  registeredIds: [],
  isDestroyed: (): boolean => true,
  destroy: EffFunction.constVoid,
});
