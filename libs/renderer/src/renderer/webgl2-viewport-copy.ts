import { THREE, ZERO } from "@effect-three/core/numbers";
import { Option, Predicate } from "effect";

import type { TextureFormat } from "#/types.ts";

import { inspectViewportTexNeeds } from "./material-tsl-aliases.ts";
import type { ViewportTextureKind } from "./scene-types.ts";
import { resolveGlTextureFormat } from "./texture-formats.ts";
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
  readonly getViewportTexture: (kind: ViewportTextureKind) => Option.Option<WebGLTexture>;
  readonly setViewportTextures: (
    color: Option.Option<WebGLTexture>,
    depth: Option.Option<WebGLTexture>,
  ) => void;
}

const applyCopyTexParams = (
  gl: WebGL2RenderingContext,
  tex: WebGLTexture,
  spec: Readonly<{ filter: number; isDepth: boolean }>,
): void => {
  gl.bindTexture(gl.TEXTURE_2D, tex);
  const pairs: readonly (readonly [number, number])[] = [
    [gl.TEXTURE_MIN_FILTER, spec.filter],
    [gl.TEXTURE_MAG_FILTER, spec.filter],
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

const attachCopySlotFbo = (
  gl: WebGL2RenderingContext,
  kind: ViewportTextureKind,
  handles: Readonly<{ framebuffer: WebGLFramebuffer; texture: WebGLTexture }>,
): void => {
  gl.bindFramebuffer(gl.FRAMEBUFFER, handles.framebuffer);
  if (kind === "depth") {
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.TEXTURE_2D,
      handles.texture,
      ZERO,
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
      ZERO,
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
  applyCopyTexParams(gl, texture, {
    filter: resolveCopyTexFilter(gl, kind, spec.format),
    isDepth: kind === "depth",
  });
  gl.texImage2D(
    gl.TEXTURE_2D,
    ZERO,
    fmt.internalFormat,
    spec.width,
    spec.height,
    ZERO,
    fmt.format,
    fmt.type,
    GL_NULL,
  );
  attachCopySlotFbo(gl, kind, { framebuffer, texture });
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
  if (spec.kind === "color" && hasGlMethod(gl, "readBuffer")) {
    gl.readBuffer(selectGlReadBuffer(gl, spec.target.framebuffer));
  }
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, spec.slot.framebuffer);
  gl.blitFramebuffer(
    ZERO,
    ZERO,
    spec.target.width,
    spec.target.height,
    ZERO,
    ZERO,
    spec.target.width,
    spec.target.height,
    selectGlBlitMask(gl, spec.kind),
    gl.NEAREST,
  );
  return spec.slot.texture;
};

const blitSingleChannel = (
  gl: WebGL2RenderingContext,
  host: GlViewportCopyHost,
  spec: Readonly<{
    kind: ViewportTextureKind;
    shouldCopy: boolean;
    formatOpt: Option.Option<TextureFormat>;
    target: GlViewportBlitTarget;
  }>,
): Option.Option<WebGLTexture> => {
  if (
    Option.isNone(spec.formatOpt) ||
    (spec.kind === "depth" && Predicate.isNull(spec.target.framebuffer))
  ) {
    return Option.none();
  }
  if (!spec.shouldCopy) {
    return host.getViewportTexture(spec.kind);
  }
  return host
    .ensureViewportCopy(spec.kind, {
      width: spec.target.width,
      height: spec.target.height,
      format: spec.formatOpt.value,
    })
    .pipe(
      Option.map((slot) => execGlChannelBlit(gl, { kind: spec.kind, target: spec.target, slot })),
    );
};

const runWithoutGlScissor = (gl: WebGL2RenderingContext, work: () => void): void => {
  const hadScissor = hasGlMethod(gl, "isEnabled") && gl.isEnabled(gl.SCISSOR_TEST);
  if (hadScissor) {
    gl.disable(gl.SCISSOR_TEST);
  }
  work();
  if (hadScissor) {
    gl.enable(gl.SCISSOR_TEST);
  }
};

const blitGlViewportSnapshot = (
  gl: WebGL2RenderingContext,
  host: GlViewportCopyHost,
  spec: Readonly<{
    target: GlViewportBlitTarget;
    copyColor: boolean;
    copyDepth: boolean;
  }>,
): void => {
  if (!hasGlMethod(gl, "blitFramebuffer")) {
    return;
  }
  let nextColor = host.getViewportTexture("color");
  let nextDepth = host.getViewportTexture("depth");
  runWithoutGlScissor(gl, () => {
    nextColor = blitSingleChannel(gl, host, {
      kind: "color",
      shouldCopy: spec.copyColor,
      formatOpt: spec.target.colorFormat,
      target: spec.target,
    });
    nextDepth = blitSingleChannel(gl, host, {
      kind: "depth",
      shouldCopy: spec.copyDepth,
      formatOpt: spec.target.depthFormat,
      target: spec.target,
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, spec.target.framebuffer);
    if (
      Predicate.isNotNull(spec.target.framebuffer) &&
      spec.target.drawBuffers.length > ZERO &&
      hasGlMethod(gl, "drawBuffers")
    ) {
      gl.drawBuffers(spec.target.drawBuffers);
    }
  });
  host.setViewportTextures(nextColor, nextDepth);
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
  #colorSnapValid = false;
  #depthSnapValid = false;

  public constructor(
    gl: WebGL2RenderingContext,
    host: GlViewportCopyHost,
    target: GlViewportBlitTarget,
  ) {
    this.#gl = gl;
    this.#host = host;
    this.#target = target;
  }

  public ensureSnapshotFor(userTextures: readonly Readonly<{ name: string }>[]): void {
    const needs = inspectViewportTexNeeds(userTextures);
    if ((needs.color && !this.#colorSnapValid) || (needs.depth && !this.#depthSnapValid)) {
      blitGlViewportSnapshot(this.#gl, this.#host, {
        target: this.#target,
        copyColor: !this.#colorSnapValid,
        copyDepth: !this.#depthSnapValid,
      });
      this.#colorSnapValid = true;
      this.#depthSnapValid = true;
    }
  }

  public markDrawn(depthWrite: boolean): void {
    this.#colorSnapValid = false;
    if (depthWrite) {
      this.#depthSnapValid = false;
    }
  }

  public finishSnapshot(): void {
    if (!this.#colorSnapValid || !this.#depthSnapValid) {
      blitGlViewportSnapshot(this.#gl, this.#host, {
        target: this.#target,
        copyColor: !this.#colorSnapValid,
        copyDepth: !this.#depthSnapValid,
      });
    }
  }
}

export const createGlViewportSnapSession = (
  gl: WebGL2RenderingContext,
  host: GlViewportCopyHost,
  target: GlViewportBlitTarget,
): GlViewportSnapSession => new GlViewportSnapSessionImpl(gl, host, target);

/** @hime5 effect-three.renderer.webgl2-viewport-copy.copy-vs */
const COPY_QUAD_VS =
  "#version 300 es\nprecision highp float;\nout vec2 vUv;\nvoid main() {\n  vec2 pos = vec2(-1.0, -1.0);\n  if (gl_VertexID == 1) { pos = vec2(3.0, -1.0); }\n  if (gl_VertexID == 2) { pos = vec2(-1.0, 3.0); }\n  vUv = pos * 0.5 + 0.5;\n  gl_Position = vec4(pos, 0.0, 1.0);\n}";

/** @hime5 effect-three.renderer.webgl2-viewport-copy.copy-fs */
const COPY_QUAD_FS =
  "#version 300 es\nprecision highp float;\nin vec2 vUv;\nuniform sampler2D uCopyTex;\nout vec4 outColor;\nvoid main() {\n  outColor = texture(uCopyTex, vUv);\n}";

export const createGlCopyQuadProgram = (gl: WebGL2RenderingContext): Option.Option<WebGLProgram> =>
  linkGlProgram(gl, COPY_QUAD_VS, COPY_QUAD_FS);

const prepareGlCopyCanvasState = (
  gl: WebGL2RenderingContext,
  size: Readonly<{ width: number; height: number }>,
): void => {
  gl.bindFramebuffer(gl.FRAMEBUFFER, GL_NULL);
  gl.viewport(ZERO, ZERO, size.width, size.height);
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
    const loc = gl.getUniformLocation(spec.program, "uCopyTex");
    if (Predicate.isNotNull(loc)) {
      gl.uniform1i(loc, ZERO);
    }
    gl.bindVertexArray(spec.vao);
    gl.drawArrays(gl.TRIANGLES, ZERO, THREE);
    gl.bindVertexArray(GL_NULL);
  });
};
