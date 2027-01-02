import { NOTHING, NO_ITEMS, STEP, WHOLE } from "@effect-three/numbers";
import { mipLevelCount } from "@effect-three/shading/textures";
import {
  Array as EffArray,
  Function as EffFunction,
  Option,
  Predicate,
  pipe,
  String as EffString,
} from "effect";

import { combineFlags } from "#/renderer/flag-bits.ts";
import type {
  WebGpuDeviceLike,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "#/renderer/scene-input/index.ts";
import { DEPTH_FORMATS, resolveGpuTextureFormat, targetPlace } from "#/renderer/targets/index.ts";
import type { RenderTargetHandle, RenderTargetPlace, TextureDescriptor } from "#/types.ts";

import { BLIT_FORMATS } from "./webgpu-mip-blit.ts";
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

/** @hime5 effect-three.renderer.webgpu-acquire.sampled-surface */
interface SampledGpuSurface {
  readonly colors: readonly WebGpuTextureLike[];
  readonly depth: Option.Option<WebGpuTextureLike>;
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
  readonly place: RenderTargetPlace;
  readonly depthLayer: number;
  readonly isVolume: boolean;
  readonly mipLevelCount: number;
  readonly samples: number;
  readonly sampled: Option.Option<SampledGpuSurface>;
  readonly sampledAt: (target: RenderTargetHandle) => Option.Option<SampledGpuSurface>;
  readonly depthAt: (target: RenderTargetHandle) => Option.Option<WebGpuTextureLike>;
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

const levelsOf = ({ texture }: RenderTargetHandle): number => {
  if (texture.mipmaps && BLIT_FORMATS.has(resolveGpuTextureFormat(texture.format))) {
    return mipLevelCount(texture.width, texture.height);
  }
  return WHOLE;
};

const createTargetColor = (
  device: WebGpuDeviceLike,
  desc: TextureDescriptor,
  mipLevels: number,
): WebGpuTextureLike => {
  const spec = {
    size: { width: desc.width, height: desc.height, depthOrArrayLayers: desc.depth },
    format: resolveGpuTextureFormat(desc.format),
    mipLevelCount: mipLevels,
    usage: combineFlags([GPU_TEX_RENDER_ATTACHMENT, GPU_TEX_COPY_SRC, GPU_TEX_BINDING]),
  };
  if (desc.kind === "3d") {
    return device.createTexture({ ...spec, dimension: "3d" });
  }
  return device.createTexture(spec);
};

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

const openLevelDepths = (
  device: WebGpuDeviceLike,
  { depthTexture, depthFormat }: ReturnType<typeof buildCustomRtDepth>,
): Readonly<{ depthAt: GpuCustomRenderTarget["depthAt"]; destroy: () => void }> => {
  const levels = new Map<number, WebGpuTextureLike>();
  return {
    depthAt: (target): Option.Option<WebGpuTextureLike> => {
      const { level } = targetPlace(target);
      if (level === NOTHING) {
        return depthTexture;
      }
      const size = { width: target.width, height: target.height, depthOrArrayLayers: 1 };
      const usage = combineFlags([GPU_TEX_RENDER_ATTACHMENT, GPU_TEX_COPY_SRC, GPU_TEX_BINDING]);
      return depthFormat.pipe(
        Option.map((format) =>
          levels.getOrInsertComputed(level, () => device.createTexture({ size, format, usage })),
        ),
      );
    },
    destroy: (): void => {
      for (const tex of [...Option.toArray(depthTexture), ...levels.values()]) {
        tex.destroy();
      }
    },
  };
};

/** @hime5 effect-three.renderer.webgpu-render-targets.most-samples */
const MOST_SAMPLES = 4;

/** @hime5 effect-three.renderer.webgpu-render-targets.unsettled-endings */
const UNSETTLED_ENDINGS = ["32float", "uint", "sint", "snorm"] as const;

const canSettle = (format: WebGpuTextureFormat): boolean =>
  !pipe(
    UNSETTLED_ENDINGS,
    EffArray.some((ending) => EffString.endsWith(ending)(format)),
  );

const samplesOf = (
  { samples, texture }: RenderTargetHandle,
  colorFormats: readonly WebGpuTextureFormat[],
): number => {
  const settles = pipe(colorFormats, EffArray.every(canSettle));
  if (samples < MOST_SAMPLES || texture.kind === "3d" || !settles) {
    return WHOLE;
  }
  return MOST_SAMPLES;
};

const makeSampledSurface = (
  device: WebGpuDeviceLike,
  { width, height }: RenderTargetHandle,
  formats: Pick<GpuCustomRenderTarget, "colorFormats" | "depthFormat">,
): SampledGpuSurface => {
  const make = (format: WebGpuTextureFormat): WebGpuTextureLike =>
    device.createTexture({
      size: { width, height, depthOrArrayLayers: 1 },
      format,
      sampleCount: MOST_SAMPLES,
      usage: combineFlags([GPU_TEX_RENDER_ATTACHMENT, GPU_TEX_BINDING]),
    });
  return {
    colors: EffArray.map(make)(formats.colorFormats),
    depth: formats.depthFormat.pipe(Option.map(make)),
  };
};

const openSampledSurfaces = (
  device: WebGpuDeviceLike,
  formats: Pick<GpuCustomRenderTarget, "colorFormats" | "depthFormat">,
): Readonly<{ open: GpuCustomRenderTarget["sampledAt"]; destroy: () => void }> => {
  const opened = new Map<string, SampledGpuSurface>();
  return {
    open: (target): Option.Option<SampledGpuSurface> => {
      if (samplesOf(target, formats.colorFormats) === WHOLE) {
        return Option.none();
      }
      const { layer, level } = targetPlace(target);
      const key = `${String(layer)}:${String(level)}`;
      return Option.some(
        opened.getOrInsertComputed(key, () => makeSampledSurface(device, target, formats)),
      );
    },
    destroy: (): void => {
      for (const { colors, depth } of opened.values()) {
        for (const tex of [...colors, ...Option.toArray(depth)]) {
          tex.destroy();
        }
      }
      opened.clear();
    },
  };
};

const buildTargetColors = (
  device: WebGpuDeviceLike,
  rt: RenderTargetHandle,
): Pick<GpuCustomRenderTarget, "colorFormats" | "colorTextures" | "mipLevelCount"> => {
  const colorTextures: WebGpuTextureLike[] = [];
  const colorFormats: WebGpuTextureFormat[] = [];
  const mipLevels = levelsOf(rt);
  for (const att of rt.attachments) {
    colorFormats.push(resolveGpuTextureFormat(att.format));
    const desc = Option.getOrElse(rt.getAttachment(att.name), () => rt.texture);
    colorTextures.push(createTargetColor(device, desc, mipLevels));
  }
  return { colorTextures, colorFormats, mipLevelCount: mipLevels };
};

export const buildCustomGpuRt = (
  device: WebGpuDeviceLike,
  rt: RenderTargetHandle,
): GpuCustomRenderTarget => {
  const colors = buildTargetColors(device, rt);
  const { colorTextures } = colors;
  const depth = buildCustomRtDepth(device, rt);
  const levelDepths = openLevelDepths(device, depth);
  const surfaces = openSampledSurfaces(device, { ...colors, ...depth });
  let destroyed = false;
  return {
    ...colors,
    ...depth,
    id: rt.id,
    version: rt.version,
    width: rt.width,
    height: rt.height,
    place: targetPlace(rt),
    depthLayer: 0,
    isVolume: rt.texture.kind === "3d",
    depthAt: levelDepths.depthAt,
    samples: samplesOf(rt, colors.colorFormats),
    sampled: Option.none(),
    sampledAt: surfaces.open,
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
      levelDepths.destroy();
      surfaces.destroy();
    },
  };
};

const placedDepthLayer = ({ depthTexture, slice }: RenderTargetHandle): number => {
  if (Predicate.isUndefined(slice) || slice.level > NOTHING || Option.isNone(depthTexture)) {
    return NOTHING;
  }
  return Math.min(slice.layer, depthTexture.value.depth - STEP);
};

export const placeGpuRt = (
  target: RenderTargetHandle,
  stored: GpuCustomRenderTarget,
): GpuCustomRenderTarget => {
  const sampled = stored.sampledAt(target);
  if (Predicate.isUndefined(target.slice)) {
    return { ...stored, sampled };
  }
  const { width, height } = target;
  return {
    ...stored,
    width,
    height,
    place: targetPlace(target),
    depthLayer: placedDepthLayer(target),
    depthTexture: stored.depthAt(target),
    sampled,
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
  place: targetPlace(rt),
  depthLayer: 0,
  isVolume: false,
  mipLevelCount: WHOLE,
  samples: WHOLE,
  sampled: Option.none(),
  sampledAt: () => Option.none(),
  depthAt: () => Option.none(),
  isDestroyed: (): boolean => true,
  destroy: EffFunction.constVoid,
});
