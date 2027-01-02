import { NOTHING, NO_ITEMS, TRIANGLE_CORNERS } from "@effect-three/numbers";
import { Option, Predicate } from "effect";

import { COPY_SOURCE, glslCopyShaders } from "#/renderer/material-program/index.ts";
import { ViewportSnapshots, isMippedKind } from "#/renderer/viewport-textures.ts";
import type { ViewportTextureKind } from "#/renderer/viewport-textures.ts";
import type { TextureFormat } from "#/types.ts";

import { resolveGlDepthAttachment, resolveGlTextureFormat } from "./textures/index.ts";
import type { DrawnSurface } from "./textures/index.ts";
import { hasGlMethod } from "./webgl2-acquire.ts";
import { linkGlProgram } from "./webgl2-programs.ts";

/** @hime5 effect-three.renderer.webgl2-viewport-copy.gl-null */
const GL_NULL = Option.getOrNull(Option.none());

/** @hime5 effect-three.renderer.webgl2-viewport-copy.slot */
export interface GlViewportCopySlot {
  readonly width: number;
  readonly height: number;
  readonly format: TextureFormat;
  readonly framebuffer: WebGLFramebuffer;
  readonly texture: WebGLTexture;
}

/** @hime5 effect-three.renderer.webgl2-viewport-copy.target */
export interface GlViewportBlitTarget {
  readonly framebuffer: WebGLFramebuffer | null;
  readonly drawn: DrawnSurface;
  readonly drawBuffers: readonly number[];
  readonly width: number;
  readonly height: number;
  readonly colorFormat: Option.Option<TextureFormat>;
  readonly depthFormat: Option.Option<TextureFormat>;
}

/** @hime5 effect-three.renderer.webgl2-viewport-copy.host */
export interface GlViewportCopyHost {
  readonly ensureViewportCopy: (
    kind: ViewportTextureKind,
    spec: Readonly<{ width: number; height: number; format: TextureFormat }>,
  ) => Option.Option<GlViewportCopySlot>;
  readonly setViewportTexture: (
    kind: ViewportTextureKind,
    texture: Option.Option<WebGLTexture>,
  ) => void;
}

const applyCopyTexParams = (
  gl: WebGL2RenderingContext,
  tex: WebGLTexture,
  spec: Readonly<{ minFilter: number; isDepth: boolean }>,
): void => {
  gl.bindTexture(gl.TEXTURE_2D, tex);
  const pairs: readonly (readonly [number, number])[] = [
    [gl.TEXTURE_MIN_FILTER, spec.minFilter],
    [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ];
  for (const [param, val] of pairs) {
    gl.texParameteri(gl.TEXTURE_2D, param, val);
  }
  if (spec.isDepth) {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.NONE);
  }
};

const resolveCopyTexFilter = (
  gl: WebGL2RenderingContext,
  kind: ViewportTextureKind,
  format: TextureFormat,
): number => {
  if (kind === "depth" || format === "rgba32float" || format === "rg32float") {
    return gl.NEAREST;
  }
  return gl.LINEAR;
};

const resolveCopyMinFilter = (
  gl: WebGL2RenderingContext,
  kind: ViewportTextureKind,
  filter: number,
): number => {
  if (!isMippedKind(kind)) {
    return filter;
  }
  if (filter === gl.LINEAR) {
    return gl.LINEAR_MIPMAP_LINEAR;
  }
  return gl.NEAREST_MIPMAP_NEAREST;
};

const attachCopySlotFbo = (
  gl: WebGL2RenderingContext,
  kind: ViewportTextureKind,
  handles: Pick<GlViewportCopySlot, "framebuffer" | "texture" | "format">,
): void => {
  gl.bindFramebuffer(gl.FRAMEBUFFER, handles.framebuffer);
  if (kind === "depth") {
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      resolveGlDepthAttachment(gl, handles.format),
      gl.TEXTURE_2D,
      handles.texture,
      NOTHING,
    );
    if (hasGlMethod(gl, "drawBuffers")) {
      gl.drawBuffers([gl.NONE]);
    }
    if (hasGlMethod(gl, "readBuffer")) {
      gl.readBuffer(gl.NONE);
    }
  } else {
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      handles.texture,
      NOTHING,
    );
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, GL_NULL);
  gl.bindTexture(gl.TEXTURE_2D, GL_NULL);
};

export const allocGlViewportCopySlot = (
  gl: WebGL2RenderingContext,
  kind: ViewportTextureKind,
  spec: Readonly<{ width: number; height: number; format: TextureFormat }>,
): Option.Option<GlViewportCopySlot> => {
  const framebuffer = gl.createFramebuffer();
  const texture = gl.createTexture();
  if (Predicate.isNull(framebuffer) || Predicate.isNull(texture)) {
    return Option.none();
  }
  const fmt = resolveGlTextureFormat(gl, spec.format);
  const filter = resolveCopyTexFilter(gl, kind, spec.format);
  applyCopyTexParams(gl, texture, {
    minFilter: resolveCopyMinFilter(gl, kind, filter),
    isDepth: kind === "depth",
  });
  gl.texImage2D(
    gl.TEXTURE_2D,
    NOTHING,
    fmt.internalFormat,
    spec.width,
    spec.height,
    NOTHING,
    fmt.format,
    fmt.type,
    GL_NULL,
  );
  attachCopySlotFbo(gl, kind, { framebuffer, texture, format: spec.format });
  return Option.some({
    width: spec.width,
    height: spec.height,
    format: spec.format,
    framebuffer,
    texture,
  });
};

export const deleteGlViewportCopySlot = (
  gl: WebGL2RenderingContext,
  slot: GlViewportCopySlot,
): void => {
  gl.deleteFramebuffer(slot.framebuffer);
  gl.deleteTexture(slot.texture);
};

const selectGlReadBuffer = (
  gl: WebGL2RenderingContext,
  framebuffer: WebGLFramebuffer | null,
): number => {
  if (Predicate.isNull(framebuffer)) {
    return gl.BACK;
  }
  return gl.COLOR_ATTACHMENT0;
};

const selectGlBlitMask = (gl: WebGL2RenderingContext, kind: ViewportTextureKind): number => {
  if (kind === "depth") {
    return gl.DEPTH_BUFFER_BIT;
  }
  return gl.COLOR_BUFFER_BIT;
};

const execGlChannelBlit = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{
    kind: ViewportTextureKind;
    target: GlViewportBlitTarget;
    slot: GlViewportCopySlot;
  }>,
): WebGLTexture => {
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, spec.target.framebuffer);
  if (spec.kind !== "depth" && hasGlMethod(gl, "readBuffer")) {
    gl.readBuffer(selectGlReadBuffer(gl, spec.target.framebuffer));
  }
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, spec.slot.framebuffer);
  gl.blitFramebuffer(
    NOTHING,
    NOTHING,
    spec.target.width,
    spec.target.height,
    NOTHING,
    NOTHING,
    spec.target.width,
    spec.target.height,
    selectGlBlitMask(gl, spec.kind),
    gl.NEAREST,
  );
  if (isMippedKind(spec.kind)) {
    gl.bindTexture(gl.TEXTURE_2D, spec.slot.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D, GL_NULL);
  }
  return spec.slot.texture;
};

const copiedFormat = (
  kind: ViewportTextureKind,
  target: GlViewportBlitTarget,
): Option.Option<TextureFormat> => {
  if (kind === "depth") {
    return target.depthFormat;
  }
  return target.colorFormat;
};

const blitSingleChannel = (
  gl: WebGL2RenderingContext,
  host: GlViewportCopyHost,
  spec: Readonly<{
    kind: ViewportTextureKind;
    target: GlViewportBlitTarget;
  }>,
): Option.Option<WebGLTexture> => {
  const format = copiedFormat(spec.kind, spec.target);
  if (
    Option.isNone(format) ||
    (spec.kind === "depth" && Predicate.isNull(spec.target.framebuffer))
  ) {
    return Option.none();
  }
  return host
    .ensureViewportCopy(spec.kind, {
      width: spec.target.width,
      height: spec.target.height,
      format: format.value,
    })
    .pipe(
      Option.map((slot) => execGlChannelBlit(gl, { kind: spec.kind, target: spec.target, slot })),
    );
};

const runWithoutGlScissor = (
  gl: WebGL2RenderingContext,
  work: () => void,
): WebGL2RenderingContext => {
  const hadScissor = hasGlMethod(gl, "isEnabled") && gl.isEnabled(gl.SCISSOR_TEST);
  if (hadScissor) {
    gl.disable(gl.SCISSOR_TEST);
  }
  work();
  if (hadScissor) {
    gl.enable(gl.SCISSOR_TEST);
  }
  return gl;
};

const rebindTarget = (gl: WebGL2RenderingContext, target: GlViewportBlitTarget): void => {
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.drawn.framebuffer);
  if (
    Predicate.isNotNull(target.framebuffer) &&
    target.drawBuffers.length > NO_ITEMS &&
    hasGlMethod(gl, "drawBuffers")
  ) {
    gl.drawBuffers(target.drawBuffers);
  }
};

const blitGlViewportSnapshot = (
  gl: WebGL2RenderingContext,
  host: GlViewportCopyHost,
  spec: Readonly<{ target: GlViewportBlitTarget; kinds: readonly ViewportTextureKind[] }>,
): void => {
  if (!hasGlMethod(gl, "blitFramebuffer")) {
    return;
  }
  const { target } = spec;
  runWithoutGlScissor(gl, () => {
    target.drawn.resolve();
    for (const kind of spec.kinds) {
      host.setViewportTexture(kind, blitSingleChannel(gl, host, { kind, target }));
    }
    rebindTarget(gl, target);
  });
};

/** @hime5 effect-three.renderer.webgl2-viewport-copy.snap-session */
export interface GlViewportSnapSession {
  readonly ensureSnapshotFor: (userTextures: readonly Readonly<{ name: string }>[]) => void;
  readonly markDrawn: (depthWrite: boolean) => void;
  readonly finishSnapshot: () => void;
}

class GlViewportSnapSessionImpl implements GlViewportSnapSession {
  readonly #gl: WebGL2RenderingContext;
  readonly #host: GlViewportCopyHost;
  readonly #target: GlViewportBlitTarget;
  readonly #snapshots = new ViewportSnapshots();

  public constructor(
    gl: WebGL2RenderingContext,
    host: GlViewportCopyHost,
    target: GlViewportBlitTarget,
  ) {
    this.#gl = gl;
    this.#host = host;
    this.#target = target;
  }

  #copy(kinds: readonly ViewportTextureKind[]): void {
    if (kinds.length > NO_ITEMS) {
      blitGlViewportSnapshot(this.#gl, this.#host, { target: this.#target, kinds });
      this.#snapshots.take(kinds);
    }
  }

  public ensureSnapshotFor(userTextures: readonly Readonly<{ name: string }>[]): void {
    this.#copy(this.#snapshots.missing(userTextures));
  }

  public markDrawn(depthWrite: boolean): void {
    this.#snapshots.markDrawn(depthWrite);
  }

  public finishSnapshot(): void {
    this.#copy(this.#snapshots.stale());
  }
}

export const createGlViewportSnapSession = (
  gl: WebGL2RenderingContext,
  host: GlViewportCopyHost,
  target: GlViewportBlitTarget,
): GlViewportSnapSession => new GlViewportSnapSessionImpl(gl, host, target);

export const createGlCopyQuadProgram = (
  gl: WebGL2RenderingContext,
): Option.Option<WebGLProgram> => {
  const { vertex, fragment } = glslCopyShaders();
  return linkGlProgram(gl, vertex, fragment);
};

const prepareGlCopyCanvasState = (
  gl: WebGL2RenderingContext,
  size: Readonly<{ width: number; height: number }>,
): void => {
  gl.bindFramebuffer(gl.FRAMEBUFFER, GL_NULL);
  gl.viewport(NOTHING, NOTHING, size.width, size.height);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);
  gl.disable(gl.BLEND);
  gl.colorMask(true, true, true, true);
};

export const presentGlTexToDefaultCanvas = (
  gl: WebGL2RenderingContext,
  spec: Readonly<{
    colorTexture: WebGLTexture;
    program: WebGLProgram;
    vao: WebGLVertexArrayObject;
    size: Readonly<{ width: number; height: number }>;
  }>,
): void => {
  runWithoutGlScissor(gl, () => {
    prepareGlCopyCanvasState(gl, spec.size);
    gl.useProgram(spec.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, spec.colorTexture);
    const loc = gl.getUniformLocation(spec.program, COPY_SOURCE);
    if (Predicate.isNotNull(loc)) {
      gl.uniform1i(loc, NOTHING);
    }
    gl.bindVertexArray(spec.vao);
    gl.drawArrays(gl.TRIANGLES, NOTHING, TRIANGLE_CORNERS);
    gl.bindVertexArray(GL_NULL);
  });
};
