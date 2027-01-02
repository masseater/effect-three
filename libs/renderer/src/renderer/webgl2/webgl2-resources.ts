import { X_OFFSET } from "@effect-three/numbers";
import { Option, Predicate } from "effect";

import { compileFullscreenVertexGlsl, compilePassGlsl } from "#/postprocessing/index.ts";
import { compileMaterialShaders } from "#/renderer/material-program/index.ts";
import type { CompiledMaterialShaders } from "#/renderer/material-program/index.ts";
import type { PrewarmController } from "#/renderer/prewarm.ts";
import { forEachSyncedExtra } from "#/renderer/scene-input/index.ts";
import type { FrameCopyTexture, VertexLayoutSchema } from "#/renderer/scene-input/index.ts";
import { isTextureHandle, normalizeTextureInput } from "#/renderer/targets/index.ts";
import type {
  MaterialDescriptor,
  PostPassDescriptor,
  RenderTargetHandle,
  TextureFormat,
  TextureHandleLike,
  TextureInput,
  TextureRegionUpload,
} from "#/types.ts";

import {
  borrowGlTexture,
  buildGlMatShaderSpec,
  clearTextureUpdateFlags,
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
  BufferGeometry,
  GlExtensions,
  GlMaterialProgramEntry,
  GlMaterialProgramReq,
  TrackedGlTexEntry,
} from "./webgl2-programs.ts";
import {
  GlRtTargetStore,
  syncGlBaseBuffers,
  syncGlExtraRanges,
  uploadVaoBuffers,
  viewportKindOf,
} from "./webgl2-rt-store.ts";
import type {
  GlCustomRenderTarget,
  GlPostTargets,
  GlVaoEntry,
  GlViewportCopyHost,
  GlViewportCopySlot,
  ViewportTextureKind,
} from "./webgl2-rt-store.ts";

export type { GlMaterialProgramEntry, GlMaterialProgramReq } from "./webgl2-programs.ts";

/** @hime5 effect-three.renderer.webgl2-res.tracker-opts */
export interface WebGl2TrackerOptions {
  readonly extensions?: GlExtensions;
  readonly prewarm?: PrewarmController;
  readonly depthFormat?: TextureFormat;
}

/** @hime5 effect-three.renderer.webgl2-res.tracker */
export interface WebGl2ResourceTracker extends GlViewportCopyHost {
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
  readonly isTargetTexture: (texture: WebGLTexture) => boolean;
  readonly ensureFrameCopy: (
    input: FrameCopyTexture,
    format: TextureFormat,
  ) => Option.Option<WebGLTexture>;
  readonly getWhiteTexture: () => Option.Option<WebGLTexture>;
  readonly getCopyQuadProgram: () => Option.Option<WebGLProgram>;
  readonly getFullscreenVao: () => Option.Option<WebGLVertexArrayObject>;
  readonly ensurePostTargets: (width: number, height: number) => Option.Option<GlPostTargets>;
  readonly ensureRenderTarget: (rt: RenderTargetHandle) => Option.Option<GlCustomRenderTarget>;
  readonly sweepDisposed: () => void;
  readonly dispose: () => void;
}

const isLentAnew = (handle: TextureHandleLike, entry: TrackedGlTexEntry): boolean =>
  handle.kind === "external" && handle.version !== entry.getVersion();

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
  readonly #copyFormats = new WeakMap<object, TextureFormat>();
  readonly #rtStore: GlRtTargetStore;

  public constructor(gl: WebGL2RenderingContext, opts: WebGl2TrackerOptions = {}) {
    this.#gl = gl;
    this.#rtStore = new GlRtTargetStore(
      gl,
      {
        register: (id, tex): void => {
          this.#texById.set(id, tex);
        },
        removeIfMatch: (id, tex): void => {
          if (this.#texById.get(id) === tex) {
            this.#texById.delete(id);
          }
        },
      },
      opts.depthFormat ?? "depth24plus",
    );
    this.#extensions = opts.extensions;
    this.#prewarm = opts.prewarm;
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
    return this.#rtStore.getInstanceMatrixBuffer();
  }

  #deleteTrackedTex(input: object, entry: TrackedGlTexEntry): void {
    if (this.#textures.delete(entry.texture)) {
      this.#gl.deleteTexture(entry.texture);
    }
    this.#texMap.delete(input);
    if (this.#texById.get(entry.id) === entry.texture) {
      this.#texById.delete(entry.id);
    }
  }

  #storeNewTex(input: TextureInput, entry: TrackedGlTexEntry): Option.Option<WebGLTexture> {
    this.#texMap.set(input, entry);
    this.#texById.set(entry.id, entry.texture);
    return Option.some(entry.texture);
  }

  #storedAs(input: TextureInput): TextureInput {
    const format = this.#copyFormats.get(input);
    if (Predicate.isUndefined(format)) {
      return input;
    }
    return { ...normalizeTextureInput(input), format, colorSpace: "no-color-space" };
  }

  #makeTexture(input: TextureInput): Option.Option<WebGLTexture> {
    return uploadSingleGlTex(this.#gl, this.#storedAs(input), this.#extensions).pipe(
      Option.tap((texture) => {
        this.#textures.add(texture);
        return Option.some(texture);
      }),
    );
  }

  #createTrackedTex(input: TextureInput): Option.Option<WebGLTexture> {
    const desc = normalizeTextureInput(input);
    const created = borrowGlTexture(input).pipe(Option.orElse(() => this.#makeTexture(input)));
    if (Option.isNone(created)) {
      return Option.none();
    }
    let version = 0;
    if (isTextureHandle(input)) {
      ({ version } = input);
      this.#texHandles.add(input);
      clearTextureUpdateFlags(input);
    }
    return this.#storeNewTex(input, makeTrackedGlTex({ ...desc, texture: created.value, version }));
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
    if (isLentAnew(handle, cached) || needsTexRecreate(handle, cached)) {
      this.#deleteTrackedTex(handle, cached);
      return this.#createTrackedTex(handle);
    }
    syncDirtyGlHandleData(this.#gl, handle, {
      texture: cached.texture,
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

  #initHandleTex(
    input: TextureHandleLike,
    cached?: TrackedGlTexEntry,
  ): Option.Option<WebGLTexture> {
    if (Predicate.isNotUndefined(cached)) {
      return this.#syncHandleTex(input, cached);
    }
    const rtTex = this.#rtStore.lookupRtTexById(input.id);
    if (Option.isSome(rtTex)) {
      return rtTex;
    }
    if (input.disposed) {
      return Option.none();
    }
    return this.#createTrackedTex(input);
  }

  public initTexture(input: TextureInput): Option.Option<WebGLTexture> {
    const cached = this.#texMap.get(input);
    if (!isTextureHandle(input)) {
      return this.#initDescriptorTex(input, cached);
    }
    return this.#initHandleTex(input, cached);
  }

  public getTexture(input: TextureInput): Option.Option<WebGLTexture> {
    return this.initTexture(input);
  }

  public ensureViewportCopy = (
    kind: ViewportTextureKind,
    spec: Readonly<{ width: number; height: number; format: TextureFormat }>,
  ): Option.Option<GlViewportCopySlot> => this.#rtStore.ensureViewportCopy(kind, spec);

  public isTargetTexture = (texture: WebGLTexture): boolean =>
    this.#rtStore.isTargetTexture(texture);

  public getViewportTexture = (kind: ViewportTextureKind): Option.Option<WebGLTexture> =>
    this.#rtStore.getViewportTexture(kind);

  public setViewportTexture = (
    kind: ViewportTextureKind,
    texture: Option.Option<WebGLTexture>,
  ): void => {
    this.#rtStore.setViewportTexture(kind, texture);
  };

  public resolveAnyTexture(raw: unknown): Option.Option<WebGLTexture> {
    const kind = viewportKindOf(raw);
    if (Option.isSome(kind)) {
      return this.#rtStore.getViewportTexture(kind.value);
    }
    return resolveGlRawTexture(raw, {
      byId: (id) => Option.fromUndefinedOr(this.#texById.get(id)),
      fromRt: (rt) =>
        this.ensureRenderTarget(rt).pipe(
          Option.flatMap((rtGl) => Option.fromUndefinedOr(rtGl.colorTextures[X_OFFSET])),
        ),
      fromTex: (tex) => this.getTexture(tex),
    });
  }

  public ensureFrameCopy = (
    input: FrameCopyTexture,
    format: TextureFormat,
  ): Option.Option<WebGLTexture> => {
    const existing = this.#texMap.get(input);
    if (Predicate.isNotUndefined(existing) && this.#copyFormats.get(input) !== format) {
      this.#deleteTrackedTex(input, existing);
    }
    this.#copyFormats.set(input, format);
    return this.initTexture(input).pipe(
      Option.tap((texture) => {
        this.#rtStore.markTargetTexture(texture);
        return Option.some(texture);
      }),
    );
  };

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

  public getWhiteTexture = (): Option.Option<WebGLTexture> => this.#rtStore.getWhiteTexture();
  public getCopyQuadProgram = (): Option.Option<WebGLProgram> => this.#rtStore.getCopyQuadProgram();
  public getFullscreenVao = (): Option.Option<WebGLVertexArrayObject> =>
    this.#rtStore.getFullscreenVao();
  public ensurePostTargets = (width: number, height: number): Option.Option<GlPostTargets> =>
    this.#rtStore.ensurePostTargets(width, height);
  public ensureRenderTarget = (rt: RenderTargetHandle): Option.Option<GlCustomRenderTarget> =>
    this.#rtStore.ensureRenderTarget(rt);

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
    this.#rtStore.dispose();
    for (const col of [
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
  opts: WebGl2TrackerOptions = {},
): WebGl2ResourceTracker => new GlResourcePool(gl, opts);
