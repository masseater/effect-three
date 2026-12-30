import { ONE, ZERO } from "@effect-three/core/numbers";
import { Option, Predicate } from "effect";

import type { RenderTargetHandle } from "#/types.ts";

import { inspectViewportTexNeeds } from "./material-tsl-aliases.ts";
import type {
  ViewportTextureKind,
  WebGpuCommandEncoderLike,
  WebGpuLoadOp,
  WebGpuRenderPassLike,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "./scene-types.ts";
import { applyGpuViewportIfSet, buildColorAttachmentViews } from "./webgpu-draw.ts";
import type { GpuPassHelperHost } from "./webgpu-draw.ts";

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
    depthFormat: "depth24plus",
  };
};

const copySingleViewportSurface = (
  encoder: WebGpuCommandEncoderLike,
  host: GpuPassHelperHost,
  spec: Readonly<{
    kind: ViewportTextureKind;
    shouldCopy: boolean;
    sourceTex: Option.Option<WebGpuTextureLike>;
    width: number;
    height: number;
    format: WebGpuTextureFormat;
  }>,
): Option.Option<WebGpuTextureLike> => {
  if (Option.isNone(spec.sourceTex)) {
    return Option.none();
  }
  if (!spec.shouldCopy) {
    return host.tracker.getViewportTexture(spec.kind);
  }
  const dstTex = host.tracker.ensureViewportCopyTexture(spec.kind, {
    width: spec.width,
    height: spec.height,
    format: spec.format,
  });
  if (Predicate.isNotUndefined(encoder.copyTextureToTexture)) {
    encoder.copyTextureToTexture(
      { texture: spec.sourceTex.value },
      { texture: dstTex },
      { width: spec.width, height: spec.height, depthOrArrayLayers: ONE },
    );
  }
  return Option.some(dstTex);
};

const copyGpuViewportTextures = (
  encoder: WebGpuCommandEncoderLike,
  host: GpuPassHelperHost,
  spec: Readonly<{
    target: Option.Option<RenderTargetHandle>;
    copyColor: boolean;
    copyDepth: boolean;
    swapColorTex: Option.Option<WebGpuTextureLike>;
  }>,
): void => {
  const src = resolveGpuViewportCopySource(host, spec.target, spec.swapColorTex);
  const nextColor = copySingleViewportSurface(encoder, host, {
    kind: "color",
    shouldCopy: spec.copyColor,
    sourceTex: src.colorTex,
    width: src.width,
    height: src.height,
    format: src.colorFormat,
  });
  const nextDepth = copySingleViewportSurface(encoder, host, {
    kind: "depth",
    shouldCopy: spec.copyDepth,
    sourceTex: src.depthTex,
    width: src.width,
    height: src.height,
    format: src.depthFormat,
  });
  host.tracker.setViewportTextures(nextColor, nextDepth);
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
  #colorSnapValid = false;
  #depthSnapValid = false;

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

  public ensureSnapshotFor(userTextures: readonly Readonly<{ name: string }>[]): void {
    const needs = inspectViewportTexNeeds(userTextures);
    if ((needs.color && !this.#colorSnapValid) || (needs.depth && !this.#depthSnapValid)) {
      this.#pass.end();
      copyGpuViewportTextures(this.#encoder, this.host, {
        target: this.#target,
        copyColor: !this.#colorSnapValid,
        copyDepth: !this.#depthSnapValid,
        swapColorTex: this.#swapColorTex,
      });
      this.#colorSnapValid = true;
      this.#depthSnapValid = true;
      this.#pass = beginTargetRenderPass(this.#encoder, this.host, {
        target: this.#target,
        clearColor: this.#clearColor,
        attachDefaultDepth: true,
        loadOp: "load",
        depthLoadOp: "load",
        swapColorTex: this.#swapColorTex,
      });
    }
  }

  public markDrawn(depthWrite: boolean): void {
    this.#colorSnapValid = false;
    if (depthWrite) {
      this.#depthSnapValid = false;
    }
  }

  public finish(): void {
    this.#pass.end();
    if (!this.#colorSnapValid || !this.#depthSnapValid) {
      copyGpuViewportTextures(this.#encoder, this.host, {
        target: this.#target,
        copyColor: !this.#colorSnapValid,
        copyDepth: !this.#depthSnapValid,
        swapColorTex: this.#swapColorTex,
      });
    }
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
