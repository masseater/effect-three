import { NOTHING } from "@effect-three/numbers";
import { Effect, Option, Predicate } from "effect";

import { frameCopyRegion } from "#/renderer/scene-collect/index.ts";
import type { FrameCopyTexture, PixelReadRegion } from "#/renderer/scene-input/index.ts";
import { canGenerateGlMipmapForFormat } from "#/renderer/targets/index.ts";
import { frameCopyKind } from "#/renderer/viewport-textures.ts";
import type { TextureFormat } from "#/types.ts";

import { GL_NULL } from "./gl-null.ts";
import { resolveGlDepthAttachment } from "./textures/index.ts";
import { bindGlSceneFramebuffer } from "./webgl2-quad.ts";
import type { GlBoundSceneTarget, GlPassHelperContext } from "./webgl2-quad.ts";

/** @hime5 effect-three.renderer.webgl2-frame-copy.spec */
interface FrameCopySpec {
  readonly into: FrameCopyTexture;
  readonly texture: WebGLTexture;
  readonly format: TextureFormat;
  readonly bound: GlBoundSceneTarget;
  readonly region: ReturnType<typeof frameCopyRegion>;
}

const copyColor = (
  { gl, extensions }: GlPassHelperContext,
  { into, texture, format, bound, region }: FrameCopySpec,
): void => {
  const { x, y, width, height } = region;
  if (Predicate.isNotNull(bound.framebuffer)) {
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
  }
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.copyTexSubImage2D(
    gl.TEXTURE_2D,
    NOTHING,
    NOTHING,
    into.height - height,
    x,
    bound.height - y - height,
    width,
    height,
  );
  if (into.mipmaps && canGenerateGlMipmapForFormat(format, extensions)) {
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  gl.bindTexture(gl.TEXTURE_2D, GL_NULL);
};

const copyDepth = (
  { gl }: GlPassHelperContext,
  { into, texture, format, bound, region }: FrameCopySpec,
): void => {
  const { x, y, width, height } = region;
  const bottom = bound.height - y - height;
  const attachment = resolveGlDepthAttachment(gl, format);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, attachment, gl.TEXTURE_2D, texture, NOTHING);
  gl.blitFramebuffer(
    x,
    bottom,
    x + width,
    bottom + height,
    NOTHING,
    into.height - height,
    width,
    into.height,
    gl.DEPTH_BUFFER_BIT,
    gl.NEAREST,
  );
  gl.deleteFramebuffer(framebuffer);
};

/** @hime5 renderer.renderer.webgl2.webgl2-frame-copy.copy-of */
const copyOf = { color: copyColor, depth: copyDepth } as const;

const copiedFormat = (
  kind: keyof typeof copyOf,
  { colorFormat, depthFormat }: GlBoundSceneTarget,
): Option.Option<TextureFormat> => {
  if (kind === "depth") {
    return depthFormat;
  }
  return colorFormat;
};

const planFrameCopy = (
  ctx: GlPassHelperContext,
  into: FrameCopyTexture,
  region: PixelReadRegion,
): Option.Option<FrameCopySpec> => {
  const bound = bindGlSceneFramebuffer(ctx, ctx.getSize(), {
    hasPost: false,
    needsOffscreenViewport: false,
  });
  const cut = frameCopyRegion(region, bound, into);
  return copiedFormat(frameCopyKind(into), bound).pipe(
    Option.flatMap((format) =>
      ctx.tracker
        .ensureFrameCopy(into, format)
        .pipe(Option.map((texture) => ({ into, texture, format, bound, region: cut }))),
    ),
  );
};

export const copyGlFrameToTexture =
  (ctx: GlPassHelperContext) =>
  (into: FrameCopyTexture, region: PixelReadRegion): Effect.Effect<void> =>
    Effect.sync(() => {
      const { gl } = ctx;
      const plan = planFrameCopy(ctx, into, region);
      if (Option.isSome(plan)) {
        gl.disable(gl.SCISSOR_TEST);
        gl.bindFramebuffer(gl.FRAMEBUFFER, plan.value.bound.framebuffer);
        copyOf[frameCopyKind(into)](ctx, plan.value);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, GL_NULL);
    });
