import { Option, Predicate } from "effect";

import type { RenderTargetHandle, TextureFormat } from "#/types.ts";

import { registerRenderTargetDisposeListener } from "./backend-shared.ts";
import { matchesCachedViewportSpec } from "./flag-bits.ts";
import type { ViewportTextureKind } from "./scene-types.ts";
import {
  allocPostPair,
  buildCustomGlRt,
  deleteCustomGlRt,
  deleteOffscreenTarget,
} from "./webgl2-alloc.ts";
import type { GlCustomRenderTarget, GlPostTargets } from "./webgl2-alloc.ts";
import { buildFullscreenVao, createWhiteGlTex } from "./webgl2-programs.ts";
import {
  allocGlViewportCopySlot,
  createGlCopyQuadProgram,
  deleteGlViewportCopySlot,
} from "./webgl2-viewport-copy.ts";
import type { GlViewportCopySlot } from "./webgl2-viewport-copy.ts";

export { syncGlBaseBuffers, syncGlExtraRanges, uploadVaoBuffers } from "./webgl2-alloc.ts";
export type { GlCustomRenderTarget, GlPostTargets, GlVaoEntry } from "./webgl2-alloc.ts";
export type { GlViewportCopyHost, GlViewportCopySlot } from "./webgl2-viewport-copy.ts";
export type { ViewportTextureKind } from "./scene-types.ts";

/** @hime5 effect-three.renderer.webgl2-rt-store.tex-id-hooks */
interface TexIdHooks {
  readonly register: (id: string, tex: WebGLTexture) => void;
  readonly removeIfMatch: (id: string, tex: WebGLTexture) => void;
}

export class GlRtTargetStore {
  readonly #gl: WebGL2RenderingContext;
  readonly #texIdHooks: TexIdHooks;
  readonly #customRts = new Map<string, GlCustomRenderTarget>();
  readonly #rtTexById = new Map<string, WebGLTexture>();
  readonly #targetTextures = new WeakSet<WebGLTexture>();
  #postTargets: Option.Option<GlPostTargets> = Option.none();
  #viewportColorCopy: Option.Option<GlViewportCopySlot> = Option.none();
  #viewportDepthCopy: Option.Option<GlViewportCopySlot> = Option.none();
  #viewportColor: Option.Option<WebGLTexture> = Option.none();
  #viewportDepth: Option.Option<WebGLTexture> = Option.none();
  #whiteTex: Option.Option<WebGLTexture> = Option.none();
  #copyProg: Option.Option<WebGLProgram> = Option.none();
  #fsVao: Option.Option<Readonly<{ vao: WebGLVertexArrayObject; buf: WebGLBuffer }>> =
    Option.none();
  #instBuf: Option.Option<WebGLBuffer> = Option.none();

  public constructor(gl: WebGL2RenderingContext, texIdHooks: TexIdHooks) {
    this.#gl = gl;
    this.#texIdHooks = texIdHooks;
  }

  public getInstanceMatrixBuffer(): Option.Option<WebGLBuffer> {
    if (Option.isNone(this.#instBuf)) {
      const buf = this.#gl.createBuffer();
      if (Predicate.isNotNull(buf)) {
        this.#instBuf = Option.some(buf);
      }
    }
    return this.#instBuf;
  }

  public getWhiteTexture(): Option.Option<WebGLTexture> {
    if (Option.isNone(this.#whiteTex)) {
      this.#whiteTex = createWhiteGlTex(this.#gl);
    }
    return this.#whiteTex;
  }

  public getCopyQuadProgram(): Option.Option<WebGLProgram> {
    if (Option.isNone(this.#copyProg)) {
      this.#copyProg = createGlCopyQuadProgram(this.#gl);
    }
    return this.#copyProg;
  }

  public getFullscreenVao(): Option.Option<WebGLVertexArrayObject> {
    if (Option.isNone(this.#fsVao)) {
      this.#fsVao = buildFullscreenVao(this.#gl);
    }
    return this.#fsVao.pipe(Option.map((entry) => entry.vao));
  }

  #getCopySlot(kind: ViewportTextureKind): Option.Option<GlViewportCopySlot> {
    if (kind === "depth") {
      return this.#viewportDepthCopy;
    }
    return this.#viewportColorCopy;
  }

  #setCopySlot(kind: ViewportTextureKind, slot: Option.Option<GlViewportCopySlot>): void {
    if (kind === "depth") {
      this.#viewportDepthCopy = slot;
      return;
    }
    this.#viewportColorCopy = slot;
  }

  public ensureViewportCopy(
    kind: ViewportTextureKind,
    spec: Readonly<{ width: number; height: number; format: TextureFormat }>,
  ): Option.Option<GlViewportCopySlot> {
    const current = this.#getCopySlot(kind);
    if (matchesCachedViewportSpec(current, spec)) {
      return current;
    }
    const created = allocGlViewportCopySlot(this.#gl, kind, spec);
    if (Option.isSome(created)) {
      if (Option.isSome(current)) {
        deleteGlViewportCopySlot(this.#gl, current.value);
      }
      this.#setCopySlot(kind, created);
    }
    return created;
  }

  public setViewportTextures(
    color: Option.Option<WebGLTexture>,
    depth: Option.Option<WebGLTexture>,
  ): void {
    this.#viewportColor = color;
    this.#viewportDepth = depth;
    for (const texture of [...Option.toArray(color), ...Option.toArray(depth)]) {
      this.#targetTextures.add(texture);
    }
  }

  public isTargetTexture(texture: WebGLTexture): boolean {
    return this.#targetTextures.has(texture);
  }

  public getViewportTexture(kind: ViewportTextureKind): Option.Option<WebGLTexture> {
    if (kind === "depth") {
      return this.#viewportDepth;
    }
    return this.#viewportColor;
  }

  public lookupRtTexById(id: string): Option.Option<WebGLTexture> {
    return Option.fromUndefinedOr(this.#rtTexById.get(id));
  }

  public ensurePostTargets(width: number, height: number): Option.Option<GlPostTargets> {
    if (
      Option.isSome(this.#postTargets) &&
      this.#postTargets.value.width === width &&
      this.#postTargets.value.height === height
    ) {
      return this.#postTargets;
    }
    const next = allocPostPair(this.#gl, width, height);
    if (Option.isSome(next)) {
      if (Option.isSome(this.#postTargets)) {
        deleteOffscreenTarget(this.#gl, this.#postTargets.value.scene);
        deleteOffscreenTarget(this.#gl, this.#postTargets.value.ping);
      }
      this.#postTargets = next;
    }
    return this.#postTargets;
  }

  #releaseRenderTarget(id: string): void {
    const existing = this.#customRts.get(id);
    if (Predicate.isUndefined(existing)) {
      return;
    }
    for (const [texId, tex] of existing.texIdEntries) {
      if (this.#rtTexById.get(texId) === tex) {
        this.#rtTexById.delete(texId);
      }
      this.#texIdHooks.removeIfMatch(texId, tex);
    }
    deleteCustomGlRt(this.#gl, existing);
    this.#customRts.delete(id);
  }

  #buildAndRegisterRt(rt: RenderTargetHandle): Option.Option<GlCustomRenderTarget> {
    this.#releaseRenderTarget(rt.id);
    const built = buildCustomGlRt(this.#gl, rt);
    if (Option.isSome(built)) {
      this.#customRts.set(rt.id, built.value);
      for (const [texId, tex] of built.value.texIdEntries) {
        this.#rtTexById.set(texId, tex);
        this.#targetTextures.add(tex);
        this.#texIdHooks.register(texId, tex);
      }
      registerRenderTargetDisposeListener(rt, () => {
        this.#releaseRenderTarget(rt.id);
      });
    }
    return built;
  }

  public ensureRenderTarget(rt: RenderTargetHandle): Option.Option<GlCustomRenderTarget> {
    if (rt.disposed) {
      this.#releaseRenderTarget(rt.id);
      return Option.none();
    }
    const existing = this.#customRts.get(rt.id);
    if (
      Predicate.isNotUndefined(existing) &&
      existing.version === rt.version &&
      existing.width === rt.width &&
      existing.height === rt.height
    ) {
      return Option.some(existing);
    }
    return this.#buildAndRegisterRt(rt);
  }

  #disposeGeometrySingletons(): void {
    if (Option.isSome(this.#fsVao)) {
      this.#gl.deleteVertexArray(this.#fsVao.value.vao);
      this.#gl.deleteBuffer(this.#fsVao.value.buf);
      this.#fsVao = Option.none();
    }
    if (Option.isSome(this.#instBuf)) {
      this.#gl.deleteBuffer(this.#instBuf.value);
      this.#instBuf = Option.none();
    }
  }

  #disposeSingletons(): void {
    if (Option.isSome(this.#whiteTex)) {
      this.#gl.deleteTexture(this.#whiteTex.value);
      this.#whiteTex = Option.none();
    }
    if (Option.isSome(this.#copyProg)) {
      this.#gl.deleteProgram(this.#copyProg.value);
      this.#copyProg = Option.none();
    }
    this.#disposeGeometrySingletons();
  }

  #disposeCopySlots(): void {
    if (Option.isSome(this.#viewportColorCopy)) {
      deleteGlViewportCopySlot(this.#gl, this.#viewportColorCopy.value);
      this.#viewportColorCopy = Option.none();
    }
    if (Option.isSome(this.#viewportDepthCopy)) {
      deleteGlViewportCopySlot(this.#gl, this.#viewportDepthCopy.value);
      this.#viewportDepthCopy = Option.none();
    }
  }

  #disposeTargets(): void {
    if (Option.isSome(this.#postTargets)) {
      deleteOffscreenTarget(this.#gl, this.#postTargets.value.scene);
      deleteOffscreenTarget(this.#gl, this.#postTargets.value.ping);
      this.#postTargets = Option.none();
    }
    this.#disposeCopySlots();
    for (const rt of this.#customRts.values()) {
      deleteCustomGlRt(this.#gl, rt);
    }
    this.#customRts.clear();
    this.#rtTexById.clear();
  }

  public dispose(): void {
    this.#disposeSingletons();
    this.#disposeTargets();
    this.#viewportColor = Option.none();
    this.#viewportDepth = Option.none();
  }
}
