import { ONE, ZERO } from "@effect-three/core/numbers";
import { Option, Predicate } from "effect";

import type { RenderTargetHandle } from "#/types.ts";

import type {
  ViewportTextureKind,
  WebGpuCommandEncoderLike,
  WebGpuLoadOp,
  WebGpuRenderPassLike,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "./scene-types.ts";
import { ViewportSnapshots } from "./viewport-textures.ts";
import { applyGpuViewportIfSet, buildColorAttachmentViews } from "./webgpu-draw.ts";
import type { GpuPassHelperHost } from "./webgpu-draw.ts";
import { encodeGpuMipChain } from "./webgpu-mip-blit.ts";
import { viewportMipCount } from "./webgpu-rt-store.ts";

export type { WebGpuRenderPassLike } from "./scene-types.ts";

const optionalLoadOps = (
  spec: Readonly<{ loadOp?: WebGpuLoadOp; depthLoadOp?: WebGpuLoadOp }>,
): Readonly<{ loadOp?: WebGpuLoadOp; depthLoadOp?: WebGpuLoadOp }> => {
  let out: Readonly<{ loadOp?: WebGpuLoadOp; depthLoadOp?: WebGpuLoadOp }> = {};
  if (Predicate.isNotUndefined(spec.loadOp)) {
    out = { ...out, loadOp: spec.loadOp };
  }
  if (Predicate.isNotUndefined(spec.depthLoadOp)) {
    out = { ...out, depthLoadOp: spec.depthLoadOp };
  }
  return out;
};

const beginCustomRtPass = (
  encoder: WebGpuCommandEncoderLike,
  host: GpuPassHelperHost,
  spec: Readonly<{
    rt: RenderTargetHandle;
    clearColor: readonly [number, number, number, number];
    loadOp?: WebGpuLoadOp;
    depthLoadOp?: WebGpuLoadOp;
  }>,
): WebGpuRenderPassLike => {
  const rtGpu = host.tracker.ensureRenderTarget(spec.rt);
  const attachments = buildColorAttachmentViews(rtGpu.colorTextures, spec.clearColor);
  const depthView = Option.match(rtGpu.depthTexture, {
    onNone: (): object => ({}),
    onSome: (tex): object => tex.createView({ dimension: "2d" }),
  });
  const colorView = Option.getOrElse(Option.fromUndefinedOr(attachments[ZERO]), () => ({
    view: depthView,
    clearColor: spec.clearColor,
  })).view;
  const pass = encoder.beginRenderPass({
    colorView,
    clearColor: spec.clearColor,
    depthView,
    colorAttachments: attachments,
    depthOnly: attachments.length === ZERO,
    ...optionalLoadOps(spec),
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
    clearColor: readonly [number, number, number, number];
    attachDefaultDepth: boolean;
    loadOp?: WebGpuLoadOp;
    depthLoadOp?: WebGpuLoadOp;
    swapColorTex?: Option.Option<WebGpuTextureLike>;
  }>,
): WebGpuRenderPassLike => {
  if (Option.isSome(spec.target)) {
    return beginCustomRtPass(encoder, host, {
      rt: spec.target.value,
      clearColor: spec.clearColor,
      ...optionalLoadOps(spec),
    });
  }
  const size = host.currentSize();
  const colorTex = Option.getOrElse(spec.swapColorTex ?? Option.none(), () =>
    host.activeColorTexture(size),
  );
  const pass = encoder.beginRenderPass({
    colorView: colorTex.createView({ dimension: "2d" }),
    clearColor: spec.clearColor,
    depthView: resolveDefaultPassDepthView(host, size, spec.attachDefaultDepth),
    ...optionalLoadOps(spec),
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
      colorTex: Option.fromUndefinedOr(rtGpu.colorTextures[ZERO]),
      colorFormat: rtGpu.colorFormats[ZERO] ?? host.format,
      depthTex: rtGpu.depthTexture,
      depthFormat: Option.getOrElse(rtGpu.depthFormat, (): WebGpuTextureFormat => "depth24plus"),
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
  };
};

const copiedSurface = (
  kind: ViewportTextureKind,
  src: GpuViewportCopySource,
): Readonly<{ texture: Option.Option<WebGpuTextureLike>; format: WebGpuTextureFormat }> => {
  if (kind === "depth") {
    return { texture: src.depthTex, format: src.depthFormat };
  }
  return { texture: src.colorTex, format: src.colorFormat };
};

const fillScreenCopy = (
  encoder: WebGpuCommandEncoderLike,
  host: GpuPassHelperHost,
  spec: Readonly<{
    kind: ViewportTextureKind;
    from: WebGpuTextureLike;
    size: Readonly<{ width: number; height: number; format: WebGpuTextureFormat }>;
  }>,
): WebGpuTextureLike => {
  const { width, height, format } = spec.size;
  const tex = host.tracker.ensureViewportCopyTexture(spec.kind, spec.size);
  const extent = { width, height, depthOrArrayLayers: ONE };
  if (Predicate.isNotUndefined(encoder.copyTextureToTexture)) {
    encoder.copyTextureToTexture({ texture: spec.from }, { texture: tex }, extent);
  }
  const mipLevelCount = viewportMipCount(spec.kind, spec.size);
  if (mipLevelCount > ONE) {
    encodeGpuMipChain(host.device, encoder, { tex, format, mipLevelCount, layer: ZERO });
  }
  return tex;
};

const copySingleViewportSurface = (
  encoder: WebGpuCommandEncoderLike,
  host: GpuPassHelperHost,
  spec: Readonly<{ kind: ViewportTextureKind; src: GpuViewportCopySource }>,
): Option.Option<WebGpuTextureLike> => {
  const { kind, src } = spec;
  const { texture, format } = copiedSurface(kind, src);
  const size = { width: src.width, height: src.height, format };
  return texture.pipe(Option.map((from) => fillScreenCopy(encoder, host, { kind, from, size })));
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
  readonly #clearColor: readonly [number, number, number, number];
  readonly #swapColorTex: Option.Option<WebGpuTextureLike>;
  #pass: WebGpuRenderPassLike;
  readonly #snapshots = new ViewportSnapshots();

  public constructor(
    encoder: WebGpuCommandEncoderLike,
    host: GpuPassHelperHost,
    spec: Readonly<{
      target: Option.Option<RenderTargetHandle>;
      clearColor: readonly [number, number, number, number];
      swapColorTex: Option.Option<WebGpuTextureLike>;
    }>,
  ) {
    this.#encoder = encoder;
    this.host = host;
    this.#target = spec.target;
    this.#clearColor = spec.clearColor;
    this.#swapColorTex = spec.swapColorTex;
    this.#pass = beginTargetRenderPass(encoder, host, {
      target: spec.target,
      clearColor: spec.clearColor,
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
    if (kinds.length === ZERO) {
      return;
    }
    this.#pass.end();
    this.#copy(kinds);
    this.#pass = beginTargetRenderPass(this.#encoder, this.host, {
      target: this.#target,
      clearColor: this.#clearColor,
      attachDefaultDepth: true,
      loadOp: "load",
      depthLoadOp: "load",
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

export const beginGpuSceneSession = (
  encoder: WebGpuCommandEncoderLike,
  host: GpuPassHelperHost,
  spec: Readonly<{
    target: Option.Option<RenderTargetHandle>;
    clearColor: readonly [number, number, number, number];
    swapColorTex?: Option.Option<WebGpuTextureLike>;
  }>,
): GpuScenePassSession =>
  new GpuScenePassSessionImpl(encoder, host, {
    target: spec.target,
    clearColor: spec.clearColor,
    swapColorTex: spec.swapColorTex ?? Option.none(),
  });
