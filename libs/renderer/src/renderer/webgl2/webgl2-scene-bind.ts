import { NO_ITEMS, X_OFFSET } from "@effect-three/numbers";
import { Option } from "effect";

import { PLAIN_OUTPUT } from "#/renderer/frame-state/index.ts";
import type { OutputPlan, RendererRuntimeState } from "#/renderer/frame-state/index.ts";
import type { MrtAttachmentSpec, RenderTargetHandle, TextureFormat } from "#/types.ts";

import { drawnDirectly } from "./textures/index.ts";
import type { GlCustomRenderTarget, GlPostTargets } from "./webgl2-fbo.ts";
import type { GlViewportBlitTarget } from "./webgl2-viewport-copy.ts";

export { presentGlTexToDefaultCanvas } from "./webgl2-viewport-copy.ts";
export type { GlViewportSnapSession } from "./webgl2-viewport-copy.ts";

/** @hime5 effect-three.renderer.webgl2-scene-bind.gl-null */
const GL_NULL = Option.getOrNull(Option.none());

/** @hime5 effect-three.renderer.webgl2-viewport-copy.bind-host */
export interface GlSceneBindHost {
  readonly gl: WebGL2RenderingContext;
  readonly state: RendererRuntimeState;
  readonly tracker: Readonly<{
    ensureRenderTarget: (rt: RenderTargetHandle) => Option.Option<GlCustomRenderTarget>;
    ensurePostTargets: (width: number, height: number) => Option.Option<GlPostTargets>;
  }>;
}

/** @hime5 effect-three.renderer.webgl2-quad.bound-target */
export interface GlBoundSceneTarget extends GlViewportBlitTarget {
  readonly postTargets: Option.Option<GlPostTargets>;
  readonly blitSceneToCanvas: boolean;
  readonly outputs: OutputPlan;
  readonly attachments: readonly MrtAttachmentSpec[];
  readonly toDefault: boolean;
}

const resolveCustomRtColorFmt = (
  activeRt: RenderTargetHandle,
  rtGl: Readonly<{
    colorTextures: readonly WebGLTexture[];
    attachments: readonly MrtAttachmentSpec[];
  }>,
): Option.Option<TextureFormat> => {
  if (rtGl.colorTextures.length === NO_ITEMS) {
    return Option.none();
  }
  return Option.fromUndefinedOr(rtGl.attachments[X_OFFSET]).pipe(
    Option.map((att) => att.format),
    Option.orElse(() => Option.some(activeRt.format)),
  );
};

const resolveCustomRtDepthFmt = (
  activeRt: RenderTargetHandle,
  depthTex: Option.Option<WebGLTexture>,
): Option.Option<TextureFormat> => {
  if (Option.isNone(depthTex)) {
    return Option.none();
  }
  return activeRt.depthTexture.pipe(Option.map((dep) => dep.format));
};

const bindActiveCustomRt = (ctx: GlSceneBindHost): Option.Option<GlBoundSceneTarget> =>
  ctx.state.getActiveRenderTarget().pipe(
    Option.flatMap((activeRt) =>
      ctx.tracker.ensureRenderTarget(activeRt).pipe(Option.map((rtGl) => ({ activeRt, rtGl }))),
    ),
    Option.map(({ activeRt, rtGl }) => {
      ctx.gl.bindFramebuffer(ctx.gl.FRAMEBUFFER, rtGl.drawn.framebuffer);
      if (rtGl.drawBuffers.length > NO_ITEMS) {
        ctx.gl.drawBuffers(rtGl.drawBuffers);
      }
      return {
        framebuffer: rtGl.framebuffer,
        drawn: rtGl.drawn,
        drawBuffers: rtGl.drawBuffers,
        width: rtGl.width,
        height: rtGl.height,
        colorFormat: resolveCustomRtColorFmt(activeRt, rtGl),
        depthFormat: resolveCustomRtDepthFmt(activeRt, rtGl.depthTexture),
        postTargets: Option.none(),
        blitSceneToCanvas: false,
        outputs: ctx.state.outputs.plan(Option.some(activeRt)),
        attachments: ctx.state.outputs.attachments(Option.some(activeRt)),
        toDefault: false,
      };
    }),
  );

export const bindGlSceneFramebuffer = (
  ctx: GlSceneBindHost,
  size: Readonly<{ width: number; height: number }>,
  opts: Readonly<{ hasPost: boolean; needsOffscreenViewport: boolean }>,
): GlBoundSceneTarget => {
  const custom = bindActiveCustomRt(ctx);
  if (Option.isSome(custom)) {
    return custom.value;
  }
  if (opts.hasPost || opts.needsOffscreenViewport) {
    const postTargets = ctx.tracker.ensurePostTargets(size.width, size.height);
    if (Option.isSome(postTargets)) {
      ctx.gl.bindFramebuffer(ctx.gl.FRAMEBUFFER, postTargets.value.scene.framebuffer);
      return {
        framebuffer: postTargets.value.scene.framebuffer,
        drawn: drawnDirectly(postTargets.value.scene.framebuffer),
        drawBuffers: [],
        width: size.width,
        height: size.height,
        colorFormat: Option.some("rgba8unorm"),
        depthFormat: Option.some(ctx.state.depthFormat),
        postTargets,
        blitSceneToCanvas: !opts.hasPost,
        outputs: PLAIN_OUTPUT,
        attachments: [],
        toDefault: true,
      };
    }
  }
  ctx.gl.bindFramebuffer(ctx.gl.FRAMEBUFFER, GL_NULL);
  return {
    framebuffer: GL_NULL,
    drawn: drawnDirectly(GL_NULL),
    drawBuffers: [],
    width: size.width,
    height: size.height,
    colorFormat: Option.some("rgba8unorm"),
    depthFormat: Option.none(),
    postTargets: Option.none(),
    blitSceneToCanvas: false,
    outputs: PLAIN_OUTPUT,
    attachments: [],
    toDefault: true,
  };
};
