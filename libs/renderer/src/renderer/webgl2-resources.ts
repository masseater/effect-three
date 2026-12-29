import { ZERO } from "@effect-three/core/numbers";
import { Option, Predicate } from "effect";

import { compileFullscreenVertexGlsl, compilePassGlsl } from "#/postprocessing/index.ts";
import type {
  BufferGeometry,
  MaterialDescriptor,
  PostPassDescriptor,
  RenderTargetHandle,
  TextureHandleLike,
  TextureInput,
  TextureRegionUpload,
} from "#/types.ts";

import {
  isTextureHandle,
  normalizeTextureInput,
  registerRenderTargetDisposeListener,
} from "./backend-shared.ts";
import { compileMaterialShaders } from "./material-shaders.ts";
import type { CompiledMaterialShaders } from "./material-shaders.ts";
import type { PrewarmController } from "./prewarm.ts";
import { forEachSyncedExtra } from "./vertex-layout.ts";
import type { VertexLayoutSchema } from "./vertex-layout.ts";
import {
  allocPostPair,
  buildCustomGlRt,
  deleteCustomGlRt,
  deleteOffscreenTarget,
  syncGlBaseBuffers,
  syncGlExtraRanges,
  uploadVaoBuffers,
} from "./webgl2-alloc.ts";
import type { GlCustomRenderTarget, GlPostTargets, GlVaoEntry } from "./webgl2-alloc.ts";
import {
  buildFullscreenVao,
  buildGlMatShaderSpec,
  clearTextureUpdateFlags,
  createWhiteGlTex,
  deleteGlResourceHandles,
  glMaterialProgramKey,
  glShadowProgramKey,
  linkGlProgram,
  makeTrackedGlTex,
  needsTexRecreate,
  resolveGlRawTexture,
  serializeGlPassParams,
  syncDirtyGlHandleData,
  tryStartParallelGlPrewarm,
  uploadGlTextureRegion,
  uploadSingleGlTex,
} from "./webgl2-programs.ts";
import type {
  GlExtensions,
  GlMaterialProgramEntry,
  GlMaterialProgramReq,
  TrackedGlTexEntry,
} from "./webgl2-programs.ts";

export type { GlPostTargets } from "./webgl2-alloc.ts";
export type { GlMaterialProgramEntry, GlMaterialProgramReq } from "./webgl2-programs.ts";

/** @hime5 effect-three.renderer.webgl2-res.tracker-opts */
export interface WebGl2TrackerOptions {
  readonly extensions?: GlExtensions;
  readonly prewarm?: PrewarmController;
}

/** @hime5 effect-three.renderer.webgl2-res.tracker */
export interface WebGl2ResourceTracker {
  readonly getMaterialProgram: (req: GlMaterialProgramReq) => Option.Option<GlMaterialProgramEntry>;
  readonly getShadowProgram: (
    material: MaterialDescriptor,
    layout: VertexLayoutSchema,
    hasInstanceMatrix?: boolean,
  ) => Option.Option<GlMaterialProgramEntry>;
  readonly getPostProgram: (pass: PostPassDescriptor) => Option.Option<WebGLProgram>;
  readonly getGeometryVao: (
    geometry: BufferGeometry,
    cacheKey?: object,
  ) => Option.Option<GlVaoEntry>;
  readonly getInstanceMatrixBuffer: () => Option.Option<WebGLBuffer>;
  readonly getTexture: (input: TextureInput) => Option.Option<WebGLTexture>;
  readonly initTexture: (input: TextureInput) => Option.Option<WebGLTexture>;
  readonly resolveAnyTexture: (raw: unknown) => Option.Option<WebGLTexture>;
  readonly uploadTextureRegion: (input: TextureInput, region: TextureRegionUpload) => void;
  readonly getWhiteTexture: () => Option.Option<WebGLTexture>;
  readonly getFullscreenVao: () => Option.Option<WebGLVertexArrayObject>;
  readonly ensurePostTargets: (width: number, height: number) => Option.Option<GlPostTargets>;
  readonly ensureRenderTarget: (rt: RenderTargetHandle) => Option.Option<GlCustomRenderTarget>;
  readonly sweepDisposed: () => void;
  readonly dispose: () => void;
}

class GlResourcePool implements WebGl2ResourceTracker {
  readonly #gl: WebGL2RenderingContext;
  readonly #extensions: GlExtensions | undefined;
  readonly #prewarm: PrewarmController | undefined;
  readonly #buffers: WebGLBuffer[] = [];
  readonly #vaos: WebGLVertexArrayObject[] = [];
  readonly #textures = new Set<WebGLTexture>();
  readonly #texHandles = new Set<TextureHandleLike>();
  readonly #programs: WebGLProgram[] = [];
  readonly #matProgs = new Map<string, GlMaterialProgramEntry>();
  readonly #shadowProgs = new Map<string, GlMaterialProgramEntry>();
  readonly #postProgs = new Map<string, WebGLProgram>();
  readonly #geoms = new WeakMap<object, GlVaoEntry>();
  readonly #texMap = new WeakMap<object, TrackedGlTexEntry>();
  readonly #texById = new Map<string, WebGLTexture>();
  readonly #customRts = new Map<string, GlCustomRenderTarget>();
  #whiteTex: Option.Option<WebGLTexture> = Option.none();
  #fsVao: Option.Option<WebGLVertexArrayObject> = Option.none();
  #instBuf: Option.Option<WebGLBuffer> = Option.none();
  #postTargets: Option.Option<GlPostTargets> = Option.none();

  public constructor(gl: WebGL2RenderingContext, opts?: WebGl2TrackerOptions) {
    this.#gl = gl;
    if (Predicate.isNotUndefined(opts)) {
      this.#extensions = opts.extensions;
      this.#prewarm = opts.prewarm;
    }
  }

  #storeProg(
    kind: "mat" | "shadow",
    key: string,
    spec: Readonly<{ program: WebGLProgram; compiled: CompiledMaterialShaders }>,
  ): Option.Option<GlMaterialProgramEntry> {
    const entry: GlMaterialProgramEntry = {
      program: spec.program,
      userUniforms: spec.compiled.userUniforms,
      userTextures: spec.compiled.userTextures,
      onObjectUpdates: spec.compiled.onObjectUpdates,
    };
    this.#programs.push(spec.program);
    if (kind === "shadow") {
      this.#shadowProgs.set(key, entry);
    } else {
      this.#matProgs.set(key, entry);
    }
    return Option.some(entry);
  }

  #compileAndCacheMat(
    key: string,
    req: GlMaterialProgramReq,
  ): Option.Option<GlMaterialProgramEntry> {
    const compiled = compileMaterialShaders(buildGlMatShaderSpec(req));
    if (
      tryStartParallelGlPrewarm(this.#gl, {
        key,
        compiled,
        extensions: this.#extensions,
        prewarm: this.#prewarm,
        onReady: (entry) => {
          this.#programs.push(entry.program);
          this.#matProgs.set(key, entry);
        },
      })
    ) {
      return Option.none();
    }
    const linked = linkGlProgram(this.#gl, compiled.vertexGlsl, compiled.fragmentGlsl);
    if (Option.isNone(linked)) {
      return Option.none();
    }
    return this.#storeProg("mat", key, { program: linked.value, compiled });
  }

  public getMaterialProgram(req: GlMaterialProgramReq): Option.Option<GlMaterialProgramEntry> {
    const key = glMaterialProgramKey(req);
    const cached = this.#matProgs.get(key);
    if (Predicate.isNotUndefined(cached)) {
      return Option.some(cached);
    }
    return this.#compileAndCacheMat(key, req);
  }

  #compileShadow(
    key: string,
    spec: Readonly<{
      material: MaterialDescriptor;
      layout: VertexLayoutSchema;
      hasInstanceMatrix: boolean;
    }>,
  ): Option.Option<GlMaterialProgramEntry> {
    const compiled = compileMaterialShaders({
      ...spec,
      vertexLayout: spec.layout,
      coordinateSystem: "webgl2",
    });
    const linked = linkGlProgram(this.#gl, compiled.shadowVertexGlsl, compiled.shadowFragmentGlsl);
    if (Option.isNone(linked)) {
      return Option.none();
    }
    return this.#storeProg("shadow", key, { program: linked.value, compiled });
  }

  public getShadowProgram(
    material: MaterialDescriptor,
    layout: VertexLayoutSchema,
    hasInstanceMatrix = false,
  ): Option.Option<GlMaterialProgramEntry> {
    const key = glShadowProgramKey(material, layout, hasInstanceMatrix);
    const cached = this.#shadowProgs.get(key);
    if (Predicate.isNotUndefined(cached)) {
      return Option.some(cached);
    }
    return this.#compileShadow(key, { material, layout, hasInstanceMatrix });
  }

  public getPostProgram(pass: PostPassDescriptor): Option.Option<WebGLProgram> {
    const key = `${pass.kind}:${String(pass.threshold)}:${String(pass.radius)}:${String(pass.strength)}:${serializeGlPassParams(pass.parameters)}`;
    const cached = this.#postProgs.get(key);
    if (Predicate.isNotUndefined(cached)) {
      return Option.some(cached);
    }
    const linked = linkGlProgram(this.#gl, compileFullscreenVertexGlsl(), compilePassGlsl(pass));
    if (Option.isSome(linked)) {
      this.#programs.push(linked.value);
      this.#postProgs.set(key, linked.value);
    }
    return linked;
  }

  #uploadAndCacheVao(key: object, geometry: BufferGeometry): Option.Option<GlVaoEntry> {
    const uploaded = uploadVaoBuffers(this.#gl, geometry);
    if (Option.isNone(uploaded)) {
      return Option.none();
    }
    this.#vaos.push(uploaded.value.entry.vao);
    this.#buffers.push(...uploaded.value.buffers);
    this.#geoms.set(key, uploaded.value.entry);
    return Option.some(uploaded.value.entry);
  }

  public getGeometryVao(geometry: BufferGeometry, cacheKey?: object): Option.Option<GlVaoEntry> {
    const key = cacheKey ?? geometry;
    const cached = this.#geoms.get(key);
    if (Predicate.isNotUndefined(cached)) {
      syncGlBaseBuffers(this.#gl, cached, geometry);
      forEachSyncedExtra(geometry, cached.extraBuffers, (tracked, attr) => {
        syncGlExtraRanges(this.#gl, tracked, attr);
      });
      return Option.some(cached);
    }
    return this.#uploadAndCacheVao(key, geometry);
  }

  public getInstanceMatrixBuffer(): Option.Option<WebGLBuffer> {
    if (Option.isNone(this.#instBuf)) {
      const buf = this.#gl.createBuffer();
      if (Predicate.isNotNull(buf)) {
        this.#buffers.push(buf);
        this.#instBuf = Option.some(buf);
      }
    }
    return this.#instBuf;
  }

  #deleteTrackedTex(input: object, entry: TrackedGlTexEntry): void {
    this.#gl.deleteTexture(entry.texture);
    this.#textures.delete(entry.texture);
    this.#texMap.delete(input);
    if (this.#texById.get(entry.id) === entry.texture) {
      this.#texById.delete(entry.id);
    }
  }

  #storeNewTex(input: TextureInput, entry: TrackedGlTexEntry): Option.Option<WebGLTexture> {
    this.#textures.add(entry.texture);
    this.#texMap.set(input, entry);
    this.#texById.set(entry.id, entry.texture);
    return Option.some(entry.texture);
  }

  #createTrackedTex(input: TextureInput): Option.Option<WebGLTexture> {
    const desc = normalizeTextureInput(input);
    const created = uploadSingleGlTex(this.#gl, input, this.#extensions);
    if (Option.isNone(created)) {
      return Option.none();
    }
    let version = ZERO;
    if (isTextureHandle(input)) {
      ({ version } = input);
      this.#texHandles.add(input);
      clearTextureUpdateFlags(input);
    }
    return this.#storeNewTex(input, makeTrackedGlTex({ ...created.value, ...desc, version }));
  }

  #syncHandleTex(
    handle: TextureHandleLike,
    cached: TrackedGlTexEntry,
  ): Option.Option<WebGLTexture> {
    if (handle.disposed) {
      this.#texHandles.delete(handle);
      this.#deleteTrackedTex(handle, cached);
      return Option.none();
    }
    if (needsTexRecreate(handle, cached)) {
      this.#deleteTrackedTex(handle, cached);
      return this.#createTrackedTex(handle);
    }
    syncDirtyGlHandleData(this.#gl, handle, {
      texture: cached.texture,
      immutable: cached.immutable,
      getVersion: cached.getVersion,
      setVersion: cached.setVersion,
      clearFlags: clearTextureUpdateFlags,
      extensions: this.#extensions,
    });
    return Option.some(cached.texture);
  }

  #initDescriptorTex(input: TextureInput, cached?: TrackedGlTexEntry): Option.Option<WebGLTexture> {
    const byId = this.#texById.get(input.id);
    if (Predicate.isNotUndefined(byId)) {
      return Option.some(byId);
    }
    if (Predicate.isNotUndefined(cached)) {
      return Option.some(cached.texture);
    }
    return this.#createTrackedTex(input);
  }

  public initTexture(input: TextureInput): Option.Option<WebGLTexture> {
    const cached = this.#texMap.get(input);
    if (!isTextureHandle(input)) {
      return this.#initDescriptorTex(input, cached);
    }
    if (Predicate.isNotUndefined(cached)) {
      return this.#syncHandleTex(input, cached);
    }
    if (input.disposed) {
      return Option.none();
    }
    return this.#createTrackedTex(input);
  }

  public getTexture(input: TextureInput): Option.Option<WebGLTexture> {
    return this.initTexture(input);
  }

  public resolveAnyTexture(raw: unknown): Option.Option<WebGLTexture> {
    return resolveGlRawTexture(raw, {
      byId: (id) => Option.fromUndefinedOr(this.#texById.get(id)),
      fromRt: (rt) =>
        this.ensureRenderTarget(rt).pipe(
          Option.flatMap((rtGl) => Option.fromUndefinedOr(rtGl.colorTextures[ZERO])),
        ),
      fromTex: (tex) => this.getTexture(tex),
    });
  }

  public uploadTextureRegion(input: TextureInput, region: TextureRegionUpload): void {
    const texOpt = this.initTexture(input);
    if (Option.isSome(texOpt)) {
      uploadGlTextureRegion(this.#gl, texOpt.value, {
        descriptor: normalizeTextureInput(input),
        region,
        extensions: this.#extensions,
      });
    }
  }

  public getWhiteTexture(): Option.Option<WebGLTexture> {
    if (Option.isNone(this.#whiteTex)) {
      const created = createWhiteGlTex(this.#gl);
      if (Option.isSome(created)) {
        this.#textures.add(created.value);
        this.#whiteTex = created;
      }
    }
    return this.#whiteTex;
  }

  public getFullscreenVao(): Option.Option<WebGLVertexArrayObject> {
    if (Option.isNone(this.#fsVao)) {
      const created = buildFullscreenVao(this.#gl);
      if (Option.isSome(created)) {
        this.#vaos.push(created.value.vao);
        this.#buffers.push(created.value.buf);
        this.#fsVao = Option.some(created.value.vao);
      }
    }
    return this.#fsVao;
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
      if (this.#texById.get(texId) === tex) {
        this.#texById.delete(texId);
      }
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
        this.#texById.set(texId, tex);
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

  public sweepDisposed(): void {
    for (const handle of this.#texHandles) {
      if (handle.disposed) {
        const cached = this.#texMap.get(handle);
        if (Predicate.isNotUndefined(cached)) {
          this.#deleteTrackedTex(handle, cached);
        }
        this.#texHandles.delete(handle);
      }
    }
  }

  public dispose(): void {
    deleteGlResourceHandles(this.#gl, {
      buffers: this.#buffers,
      vaos: this.#vaos,
      textures: this.#textures,
      programs: this.#programs,
    });
    if (Option.isSome(this.#postTargets)) {
      deleteOffscreenTarget(this.#gl, this.#postTargets.value.scene);
      deleteOffscreenTarget(this.#gl, this.#postTargets.value.ping);
      this.#postTargets = Option.none();
    }
    for (const rt of this.#customRts.values()) {
      deleteCustomGlRt(this.#gl, rt);
    }
    for (const col of [
      this.#customRts,
      this.#matProgs,
      this.#shadowProgs,
      this.#postProgs,
      this.#texById,
      this.#textures,
      this.#texHandles,
    ]) {
      col.clear();
    }
  }
}

export const createWebGl2Tracker = (
  gl: WebGL2RenderingContext,
  opts?: WebGl2TrackerOptions,
): WebGl2ResourceTracker => new GlResourcePool(gl, opts);
