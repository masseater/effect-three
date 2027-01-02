import { LONE_ITEM, NOTHING, NO_ITEMS, STEP, WHOLE, X_OFFSET } from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate, pipe } from "effect";

import { resumeSurface } from "#/renderer/frame-state/index.ts";
import type { SurfaceOpening } from "#/renderer/frame-state/index.ts";
import { frameCopyRegion, isScreen } from "#/renderer/scene-collect/index.ts";
import type {
  FrameCopyTexture,
  PixelReadRegion,
  WebGpuColorAttachmentSpec,
  WebGpuCommandEncoderLike,
  WebGpuDeviceLike,
  WebGpuLoadOp,
  WebGpuRenderPassLike,
  WebGpuRenderPassSpec,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "#/renderer/scene-input/index.ts";
import type { ViewportTextureKind } from "#/renderer/viewport-textures.ts";
import { ViewportSnapshots, frameCopyKind } from "#/renderer/viewport-textures.ts";
import type { RenderTargetHandle, RenderTargetPlace } from "#/types.ts";

import { applyGpuViewportIfSet } from "./webgpu-draw.ts";
import type { GpuPassHelperHost } from "./webgpu-draw.ts";
import {
  encodeGpuMipChain,
  generateGpuBlitMipmaps,
  levelView,
  settleGpuDepth,
} from "./webgpu-mip-blit.ts";
import { viewportMipCount } from "./webgpu-rt-store.ts";
import type { GpuCustomRenderTarget } from "./webgpu-rt-store.ts";

export type { WebGpuRenderPassLike } from "#/renderer/scene-input/index.ts";

type ClearColors = SurfaceOpening["colors"];

type ClearColor = ClearColors[number];

const colorAt = (colors: ClearColors, index: number): ClearColor =>
  colors[index] ?? [NOTHING, NOTHING, NOTHING, WHOLE];

const volumeAttachments = (
  { colorTextures, place: { layer, level } }: GpuCustomRenderTarget,
  clearColors: ClearColors,
): readonly WebGpuColorAttachmentSpec[] =>
  EffArray.map((tex: WebGpuTextureLike, index: number) => ({
    view: tex.createView({ dimension: "3d", baseMipLevel: level, mipLevelCount: 1 }),
    clearColor: colorAt(clearColors, index),
    depthSlice: layer,
  }))(colorTextures);

const buildColorAttachmentViews = (
  target: GpuCustomRenderTarget,
  clearColors: ClearColors,
): readonly WebGpuColorAttachmentSpec[] => {
  if (target.isVolume) {
    return volumeAttachments(target, clearColors);
  }
  const { layer, level } = target.place;
  const settled = EffArray.map((tex: WebGpuTextureLike) => levelView(tex, level, layer))(
    target.colorTextures,
  );
  if (Option.isNone(target.sampled)) {
    return EffArray.map((view: object, index: number) => ({
      view,
      clearColor: colorAt(clearColors, index),
    }))(settled);
  }
  return pipe(
    EffArray.zip(target.sampled.value.colors, settled),
    EffArray.map(([drawn, resolveView], index) => ({
      view: drawn.createView({ dimension: "2d" }),
      clearColor: colorAt(clearColors, index),
      resolveView,
    })),
  );
};

const drawnDepthView = ({ sampled, depthTexture, depthLayer }: GpuCustomRenderTarget): object => {
  const drawn = sampled.pipe(Option.flatMap(({ depth }) => depth));
  if (Option.isSome(drawn)) {
    return drawn.value.createView({ dimension: "2d" });
  }
  return Option.match(depthTexture, {
    onNone: (): object => ({}),
    onSome: (tex): object => levelView(tex, NOTHING, depthLayer),
  });
};

const refreshGpuTargetLevels = (
  device: WebGpuDeviceLike,
  { depth = WHOLE, mipmapsAutoUpdate = true }: RenderTargetHandle,
  drawn: GpuCustomRenderTarget,
): void => {
  if (!mipmapsAutoUpdate || drawn.mipLevelCount === WHOLE) {
    return;
  }
  for (const [index, tex] of drawn.colorTextures.entries()) {
    const format = drawn.colorFormats[index] ?? "rgba8unorm";
    for (const layer of EffArray.range(NOTHING, depth - STEP)) {
      generateGpuBlitMipmaps(device, tex, { format, mipLevelCount: drawn.mipLevelCount, layer });
    }
  }
};

const settleTargetDepth = (device: WebGpuDeviceLike, drawn: GpuCustomRenderTarget): void => {
  if (Option.isNone(drawn.sampled) || Option.isNone(drawn.depthTexture)) {
    return;
  }
  const encoder = device.createCommandEncoder();
  settleGpuDepth(device, encoder, drawn);
  device.queue.submit([encoder.finish()]);
};

export const finishGpuTarget = (
  { device, tracker }: GpuPassHelperHost,
  target: Option.Option<RenderTargetHandle>,
): void => {
  if (Option.isNone(target)) {
    return;
  }
  const drawn = tracker.ensureRenderTarget(target.value);
  refreshGpuTargetLevels(device, target.value, drawn);
  if (!isScreen(target)) {
    settleTargetDepth(device, drawn);
  }
};

const loadOf = (isCleared: boolean): WebGpuLoadOp => {
  if (isCleared) {
    return "clear";
  }
  return "load";
};

const openingOps = ({
  rgba,
  depth,
  stencil,
  parts,
}: SurfaceOpening): Omit<WebGpuRenderPassSpec, "colorView" | "depthView"> => ({
  clearColor: rgba,
  clearDepth: depth,
  clearStencil: stencil,
  loadOp: loadOf(parts.color),
  depthLoadOp: loadOf(parts.depth),
  stencilLoadOp: loadOf(parts.stencil),
});

const beginCustomRtPass = (
  encoder: WebGpuCommandEncoderLike,
  host: GpuPassHelperHost,
  spec: Readonly<{
    rt: RenderTargetHandle;
    opening: SurfaceOpening;
  }>,
): WebGpuRenderPassLike => {
  const rtGpu = host.tracker.ensureRenderTarget(spec.rt);
  const attachments = buildColorAttachmentViews(rtGpu, spec.opening.colors);
  const depthView = drawnDepthView(rtGpu);
  const colorView = Option.getOrElse(Option.fromUndefinedOr(attachments[X_OFFSET]), () => ({
    view: depthView,
    clearColor: spec.opening.rgba,
  })).view;
  const pass = encoder.beginRenderPass({
    ...openingOps(spec.opening),
    colorView,
    depthView,
    colorAttachments: attachments,
    depthOnly: attachments.length === NO_ITEMS,
  });
  applyGpuViewportIfSet(pass, host.state.getActiveViewport());
  return pass;
};

const resolveDefaultPassDepthView = (
  host: GpuPassHelperHost,
  size: Readonly<{ width: number; height: number }>,
  attachDefaultDepth: boolean,
): object => {
  if (!attachDefaultDepth) {
    return {};
  }
  return host.tracker
    .ensureTargets(size.width, size.height, host.format)
    .depthTexture.createView({ dimension: "2d" });
};

export const beginTargetRenderPass = (
  encoder: WebGpuCommandEncoderLike,
  host: GpuPassHelperHost,
  spec: Readonly<{
    target: Option.Option<RenderTargetHandle>;
    opening: SurfaceOpening;
    attachDefaultDepth: boolean;
    swapColorTex?: Option.Option<WebGpuTextureLike>;
  }>,
): WebGpuRenderPassLike => {
  if (Option.isSome(spec.target)) {
    return beginCustomRtPass(encoder, host, {
      rt: spec.target.value,
      opening: spec.opening,
    });
  }
  const size = host.currentSize();
  const colorTex = Option.getOrElse(spec.swapColorTex ?? Option.none(), () =>
    host.activeColorTexture(size),
  );
  const pass = encoder.beginRenderPass({
    ...openingOps(spec.opening),
    colorView: colorTex.createView({ dimension: "2d" }),
    depthView: resolveDefaultPassDepthView(host, size, spec.attachDefaultDepth),
  });
  applyGpuViewportIfSet(pass, host.state.getActiveViewport());
  return pass;
};

/** @hime5 effect-three.renderer.webgpu-quad.viewport-src */
interface GpuViewportCopySource {
  readonly width: number;
  readonly height: number;
  readonly colorTex: Option.Option<WebGpuTextureLike>;
  readonly colorFormat: WebGpuTextureFormat;
  readonly depthTex: Option.Option<WebGpuTextureLike>;
  readonly depthFormat: WebGpuTextureFormat;
  readonly colorPlace: RenderTargetPlace;
  readonly depthLayer: number;
}

const resolveGpuViewportCopySource = (
  host: GpuPassHelperHost,
  target: Option.Option<RenderTargetHandle>,
  swapColorTex: Option.Option<WebGpuTextureLike>,
): GpuViewportCopySource => {
  if (Option.isSome(target)) {
    const rtGpu = host.tracker.ensureRenderTarget(target.value);
    return {
      width: rtGpu.width,
      height: rtGpu.height,
      colorTex: Option.fromUndefinedOr(rtGpu.colorTextures[X_OFFSET]),
      colorFormat: rtGpu.colorFormats[X_OFFSET] ?? host.format,
      depthTex: rtGpu.depthTexture,
      depthFormat: Option.getOrElse(rtGpu.depthFormat, (): WebGpuTextureFormat => "depth24plus"),
      colorPlace: rtGpu.place,
      depthLayer: rtGpu.depthLayer,
    };
  }
  const size = host.currentSize();
  const targets = host.tracker.ensureTargets(size.width, size.height, host.format);
  return {
    width: size.width,
    height: size.height,
    colorTex: swapColorTex.pipe(Option.orElse(() => Option.some(host.activeColorTexture(size)))),
    colorFormat: host.format,
    depthTex: Option.some(targets.depthTexture),
    depthFormat: host.state.depthFormat,
    colorPlace: { layer: 0, level: 0 },
    depthLayer: 0,
  };
};

/** @hime5 effect-three.renderer.webgpu-quad.copied-surface */
interface CopiedSurface extends RenderTargetPlace {
  readonly texture: Option.Option<WebGpuTextureLike>;
  readonly format: WebGpuTextureFormat;
}

const copiedSurface = (kind: ViewportTextureKind, src: GpuViewportCopySource): CopiedSurface => {
  if (kind === "depth") {
    const { depthTex, depthFormat, depthLayer } = src;
    return { texture: depthTex, format: depthFormat, layer: depthLayer, level: NOTHING };
  }
  return { texture: src.colorTex, format: src.colorFormat, ...src.colorPlace };
};

const fillScreenCopy = (
  encoder: WebGpuCommandEncoderLike,
  host: GpuPassHelperHost,
  spec: Readonly<{
    kind: ViewportTextureKind;
    from: WebGpuTextureLike;
    place: RenderTargetPlace;
    size: Readonly<{ width: number; height: number; format: WebGpuTextureFormat }>;
  }>,
): WebGpuTextureLike => {
  const { width, height, format } = spec.size;
  const { layer, level } = spec.place;
  const tex = host.tracker.ensureViewportCopyTexture(spec.kind, spec.size);
  if (Predicate.isNotUndefined(encoder.copyTextureToTexture)) {
    encoder.copyTextureToTexture(
      { texture: spec.from, origin: [NOTHING, NOTHING, layer], mipLevel: level },
      { texture: tex },
      { width, height, depthOrArrayLayers: 1 },
    );
  }
  const mipLevelCount = viewportMipCount(spec.kind, spec.size);
  if (mipLevelCount > LONE_ITEM) {
    encodeGpuMipChain(host.device, encoder, { tex, format, mipLevelCount, layer: 0 });
  }
  return tex;
};

const copySingleViewportSurface = (
  encoder: WebGpuCommandEncoderLike,
  host: GpuPassHelperHost,
  spec: Readonly<{ kind: ViewportTextureKind; src: GpuViewportCopySource }>,
): Option.Option<WebGpuTextureLike> => {
  const { kind, src } = spec;
  const { texture, format, ...place } = copiedSurface(kind, src);
  const size = { width: src.width, height: src.height, format };
  return texture.pipe(
    Option.map((from) => fillScreenCopy(encoder, host, { kind, from, size, place })),
  );
};

const copyGpuViewportTextures = (
  encoder: WebGpuCommandEncoderLike,
  host: GpuPassHelperHost,
  spec: Readonly<{
    target: Option.Option<RenderTargetHandle>;
    kinds: readonly ViewportTextureKind[];
    swapColorTex: Option.Option<WebGpuTextureLike>;
  }>,
): void => {
  const src = resolveGpuViewportCopySource(host, spec.target, spec.swapColorTex);
  if (Option.isSome(spec.target) && EffArray.contains(spec.kinds, "depth")) {
    settleGpuDepth(host.device, encoder, host.tracker.ensureRenderTarget(spec.target.value));
  }
  for (const kind of spec.kinds) {
    const copied = copySingleViewportSurface(encoder, host, { kind, src });
    host.tracker.setViewportTexture(kind, copied);
  }
};

/** @hime5 effect-three.renderer.webgpu-quad.pass-session */
export interface GpuScenePassSession {
  readonly host: GpuPassHelperHost;
  readonly getPass: () => WebGpuRenderPassLike;
  readonly ensureSnapshotFor: (userTextures: readonly Readonly<{ name: string }>[]) => void;
  readonly markDrawn: (depthWrite: boolean) => void;
  readonly finish: () => void;
}

class GpuScenePassSessionImpl implements GpuScenePassSession {
  public readonly host: GpuPassHelperHost;
  readonly #encoder: WebGpuCommandEncoderLike;
  readonly #target: Option.Option<RenderTargetHandle>;
  readonly #opening: SurfaceOpening;
  readonly #swapColorTex: Option.Option<WebGpuTextureLike>;
  #pass: WebGpuRenderPassLike;
  readonly #snapshots = new ViewportSnapshots();

  public constructor(
    encoder: WebGpuCommandEncoderLike,
    host: GpuPassHelperHost,
    spec: Readonly<{
      target: Option.Option<RenderTargetHandle>;
      opening: SurfaceOpening;
      swapColorTex: Option.Option<WebGpuTextureLike>;
    }>,
  ) {
    this.#encoder = encoder;
    this.host = host;
    this.#target = spec.target;
    this.#opening = spec.opening;
    this.#swapColorTex = spec.swapColorTex;
    this.#pass = beginTargetRenderPass(encoder, host, {
      target: spec.target,
      opening: spec.opening,
      attachDefaultDepth: true,
      swapColorTex: spec.swapColorTex,
    });
  }

  public getPass = (): WebGpuRenderPassLike => this.#pass;

  #copy(kinds: readonly ViewportTextureKind[]): void {
    copyGpuViewportTextures(this.#encoder, this.host, {
      target: this.#target,
      kinds,
      swapColorTex: this.#swapColorTex,
    });
    this.#snapshots.take(kinds);
  }

  public ensureSnapshotFor(userTextures: readonly Readonly<{ name: string }>[]): void {
    const kinds = this.#snapshots.missing(userTextures);
    if (kinds.length === NO_ITEMS) {
      return;
    }
    this.#pass.end();
    this.#copy(kinds);
    this.#pass = beginTargetRenderPass(this.#encoder, this.host, {
      target: this.#target,
      opening: resumeSurface(this.#opening),
      attachDefaultDepth: true,
      swapColorTex: this.#swapColorTex,
    });
  }

  public markDrawn(depthWrite: boolean): void {
    this.#snapshots.markDrawn(depthWrite);
  }

  public finish(): void {
    this.#pass.end();
    this.#copy(this.#snapshots.stale());
  }
}

const encodeFrameCopy = (
  encoder: WebGpuCommandEncoderLike,
  host: GpuPassHelperHost,
  spec: Readonly<{
    from: WebGpuTextureLike;
    place: RenderTargetPlace;
    format: WebGpuTextureFormat;
    slot: ReturnType<GpuPassHelperHost["tracker"]["ensureFrameCopy"]>;
    region: ReturnType<typeof frameCopyRegion>;
  }>,
): void => {
  const { from, format, slot, region } = spec;
  const { x, y, width, height } = region;
  const { texture: tex, mipLevelCount } = slot;
  if (Predicate.isNotUndefined(encoder.copyTextureToTexture)) {
    const { layer, level } = spec.place;
    const source = { texture: from, origin: [x, y, layer], mipLevel: level } as const;
    encoder.copyTextureToTexture(
      source,
      { texture: tex },
      { width, height, depthOrArrayLayers: 1 },
    );
  }
  if (mipLevelCount > LONE_ITEM) {
    encodeGpuMipChain(host.device, encoder, { tex, format, mipLevelCount, layer: 0 });
  }
};

export const copyGpuFrameToTexture = (
  host: GpuPassHelperHost,
  into: FrameCopyTexture,
  region: PixelReadRegion,
): void => {
  const target = host.state.getActiveRenderTarget();
  const source = resolveGpuViewportCopySource(host, target, Option.none());
  const { texture, format, ...place } = copiedSurface(frameCopyKind(into), source);
  if (Option.isNone(texture)) {
    return;
  }
  const slot = host.tracker.ensureFrameCopy(into, format);
  const encoder = host.device.createCommandEncoder();
  encodeFrameCopy(encoder, host, {
    from: texture.value,
    place,
    format,
    slot,
    region: frameCopyRegion(region, source, slot),
  });
  host.device.queue.submit([encoder.finish()]);
};

export const beginGpuSceneSession = (
  encoder: WebGpuCommandEncoderLike,
  host: GpuPassHelperHost,
  spec: Readonly<{
    target: Option.Option<RenderTargetHandle>;
    opening: SurfaceOpening;
    swapColorTex?: Option.Option<WebGpuTextureLike>;
  }>,
): GpuScenePassSession =>
  new GpuScenePassSessionImpl(encoder, host, {
    target: spec.target,
    opening: spec.opening,
    swapColorTex: spec.swapColorTex ?? Option.none(),
  });
