import {
  CUBE_FACES,
  NOTHING,
  NO_ITEMS,
  SQUARED,
  STEP,
  WHOLE,
  W_OFFSET,
  X_OFFSET,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Number as EffNumber, Option, Predicate } from "effect";

import { copyCpuTextureRegion, rawTextureViewFromBytes } from "#/renderer/frame-state/index.ts";
import type { RendererRuntimeState } from "#/renderer/frame-state/index.ts";
import {
  buildHeadlessStoredTex,
  bytesPerPixelForFormat,
  createCpuBuffers,
  normalizeTextureInput,
  registerRenderTargetDisposeListener,
  sliceCpuBuffers,
  targetOwner,
  targetPlace,
} from "#/renderer/targets/index.ts";
import type {
  HeadlessCpuBuffers as HeadlessBuffers,
  HeadlessStoredTex,
} from "#/renderer/targets/index.ts";
import { ViewportSnapshots } from "#/renderer/viewport-textures.ts";
import type {
  CameraState,
  MaterialDescriptor,
  RenderTargetHandle,
  TextureInput,
  TextureRegionUpload,
} from "#/types.ts";

import { cutFrame, withCubeDepthFace, withCubeFace } from "./headless-raster.ts";
import type {
  CubeFaceWrite,
  CubeTarget,
  FrameCopyTexture,
  HeadlessTslFragmentEval,
  PixelReadRegion,
  SceneDrawItem,
} from "./headless-raster.ts";
import { finalizeHeadlessRgba } from "./headless-shading.ts";
import { collectQuadUniformsAndTex, compileMaterialShaders } from "./headless-tsl-cache.ts";
import { evalHookAtPixel, extractSampleableFromRaw, pickQuadHook } from "./headless-tsl-eval.ts";
import type { HeadlessSampleableTex, QuadHookSpec } from "./headless-tsl-eval.ts";

export { normalizeCameraInput, readSceneFog } from "#/renderer/scene-input/index.ts";
export { renderHeadlessFullscreenQuad } from "./headless-tsl-eval.ts";
export type {
  CanvasSurface,
  GpuRendererService,
  PixelReadRegion,
  SceneRenderInput,
} from "#/renderer/scene-input/index.ts";

/** @hime5 effect-three.renderer.headless-pool.api */
export interface HeadlessPoolApi {
  readonly getMain: (width: number, height: number) => HeadlessBuffers;
  readonly getTarget: (rt: RenderTargetHandle) => HeadlessBuffers;
  readonly storeTexture: (input: TextureInput) => void;
  readonly storeFrameCopy: (
    input: FrameCopyTexture,
    bufs: HeadlessBuffers,
    region: PixelReadRegion,
  ) => void;
  readonly storeCubeFace: (target: CubeTarget, write: CubeFaceWrite) => void;
  readonly storeTextureRegion: (input: TextureInput, region: TextureRegionUpload) => void;
  readonly recordViewportSnapshot: (bufs: HeadlessBuffers) => void;
  readonly resolveSampleable: (raw: unknown) => Option.Option<HeadlessSampleableTex>;
}

/** @hime5 effect-three.renderer.headless-pool.tsl-session */
export interface HeadlessDrawTslSession {
  readonly prepareDraw: (item: SceneDrawItem) => Option.Option<HeadlessTslFragmentEval>;
  readonly markDrawn: (depthWrite: boolean) => void;
}

const sampleableFromStored = (stored: HeadlessStoredTex): Option.Option<HeadlessSampleableTex> => {
  const faces = stored.getCubeFaces();
  if (faces.length > NO_ITEMS) {
    return Option.some({
      width: stored.width,
      height: stored.height,
      depth: 6,
      format: stored.format,
      cubeFaces: faces,
    });
  }
  const mip0 = stored.getMip(NOTHING);
  if (Predicate.isNotUndefined(mip0)) {
    return Option.some({
      width: stored.width,
      height: stored.height,
      depth: stored.depth,
      format: stored.format,
      rawData: rawTextureViewFromBytes(mip0, stored.format),
    });
  }
  return Option.none();
};

export class HeadlessSurfacePool implements HeadlessPoolApi {
  #main: HeadlessBuffers;
  readonly #targets = new Map<string, HeadlessBuffers>();
  readonly #layers = new Map<string, Map<string, HeadlessBuffers>>();
  readonly #rtTexById = new Map<string, HeadlessSampleableTex>();
  readonly #textures = new Map<string, HeadlessStoredTex>();
  #viewportColor: Option.Option<HeadlessSampleableTex> = Option.none();
  #viewportDepth: Option.Option<HeadlessSampleableTex> = Option.none();

  public constructor(width: number, height: number) {
    this.#main = createCpuBuffers(width, height);
  }

  public getMain(width: number, height: number): HeadlessBuffers {
    if (this.#main.width !== width || this.#main.height !== height) {
      this.#main = createCpuBuffers(width, height);
    }
    return this.#main;
  }

  public recordViewportSnapshot(bufs: HeadlessBuffers): void {
    this.#viewportColor = Option.some({
      width: bufs.width,
      height: bufs.height,
      depth: 1,
      format: "rgba16float",
      linearBuf: new Float32Array(bufs.linearBuf),
    });
    this.#viewportDepth = Option.some({
      width: bufs.width,
      height: bufs.height,
      depth: 1,
      format: "depth24plus",
      depthBuf: new Float32Array(bufs.depthBuf),
    });
  }

  #registerRtSampleables(rt: RenderTargetHandle, bufs: HeadlessBuffers): void {
    const colorSample: HeadlessSampleableTex = {
      width: bufs.width,
      height: bufs.height,
      depth: rt.depth ?? WHOLE,
      format: rt.format,
      linearBuf: bufs.linearBuf,
    };
    this.#rtTexById.set(rt.id, colorSample);
    this.#rtTexById.set(`${rt.id}-color`, colorSample);
    for (const att of rt.attachments) {
      this.#rtTexById.set(`${rt.id}-${att.name}`, { ...colorSample, format: att.format });
    }
    if (Option.isSome(rt.depthTexture)) {
      const depthSample: HeadlessSampleableTex = {
        width: bufs.width,
        height: bufs.height,
        depth: 1,
        format: rt.depthTexture.value.format,
        depthBuf: bufs.depthBuf,
      };
      this.#rtTexById.set(`${rt.id}-depth`, depthSample);
      this.#rtTexById.set(rt.depthTexture.value.id, depthSample);
    }
  }

  #releaseRt(rt: RenderTargetHandle): void {
    this.#layers.delete(rt.id);
    this.#targets.delete(rt.id);
    this.#rtTexById.delete(rt.id);
    this.#rtTexById.delete(`${rt.id}-color`);
    for (const att of rt.attachments) {
      this.#rtTexById.delete(`${rt.id}-${att.name}`);
    }
    this.#rtTexById.delete(`${rt.id}-depth`);
    if (Option.isSome(rt.depthTexture)) {
      this.#rtTexById.delete(rt.depthTexture.value.id);
    }
  }

  #slicesOf({ id }: RenderTargetHandle): Map<string, HeadlessBuffers> {
    return this.#layers.getOrInsertComputed(id, () => new Map<string, HeadlessBuffers>());
  }

  #levelOf(rt: RenderTargetHandle): HeadlessBuffers {
    const { layer, level } = targetPlace(rt);
    const key = `${String(rt.version)}:${String(layer)}:${String(level)}`;
    return this.#slicesOf(rt).getOrInsertComputed(key, () => createCpuBuffers(rt.width, rt.height));
  }

  #openLayers(rt: RenderTargetHandle, depth: number): void {
    const slices = this.#slicesOf(rt);
    slices.clear();
    const base = createCpuBuffers(rt.width, rt.height);
    const texels = new Float32Array(base.linearBuf.length * depth);
    for (let layer = 0; layer < depth; layer += STEP) {
      const key = `${String(rt.version)}:${String(layer)}:0`;
      slices.set(key, sliceCpuBuffers(base, texels, layer));
    }
    this.#registerRtSampleables(rt, { ...base, linearBuf: texels });
    registerRenderTargetDisposeListener(rt, () => {
      this.#releaseRt(rt);
    });
  }

  public getTarget(rt: RenderTargetHandle): HeadlessBuffers {
    const { depth = WHOLE } = rt;
    if (targetPlace(rt).level > NOTHING) {
      return this.#levelOf(rt);
    }
    if (depth === WHOLE) {
      return this.#getFlat(targetOwner(rt));
    }
    if (!this.#slicesOf(rt).has(`${String(rt.version)}:0:0`)) {
      this.#openLayers(targetOwner(rt), depth);
    }
    return this.#levelOf(rt);
  }

  #getFlat(rt: RenderTargetHandle): HeadlessBuffers {
    const existing = this.#targets.get(rt.id);
    if (
      Predicate.isNotUndefined(existing) &&
      existing.width === rt.width &&
      existing.height === rt.height
    ) {
      return existing;
    }
    const created = createCpuBuffers(rt.width, rt.height);
    this.#targets.set(rt.id, created);
    this.#registerRtSampleables(rt, created);
    registerRenderTargetDisposeListener(rt, () => {
      this.#releaseRt(rt);
    });
    return created;
  }

  public storeTexture(input: TextureInput): void {
    this.#textures.set(
      normalizeTextureInput(input).id,
      buildHeadlessStoredTex(input, bytesPerPixelForFormat),
    );
  }

  public storeFrameCopy(
    input: FrameCopyTexture,
    bufs: HeadlessBuffers,
    region: PixelReadRegion,
  ): void {
    this.#rtTexById.set(input.id, cutFrame(input, bufs, region));
  }

  public storeCubeFace({ texture: { id }, depthTexture }: CubeTarget, write: CubeFaceWrite): void {
    if (write.level !== NOTHING) {
      return;
    }
    const drawn = this.getTarget(write.source);
    this.#rtTexById.set(id, withCubeFace(this.#resolveById(id), drawn, write.face));
    if (Option.isSome(depthTexture)) {
      const kept = depthTexture.value.id;
      this.#rtTexById.set(kept, withCubeDepthFace(this.#resolveById(kept), drawn, write.face));
    }
  }

  public storeTextureRegion(input: TextureInput, region: TextureRegionUpload): void {
    const desc = normalizeTextureInput(input);
    const entry = this.#textures.getOrInsertComputed(desc.id, () =>
      buildHeadlessStoredTex(input, bytesPerPixelForFormat),
    );
    const mip = Math.max(NOTHING, Math.trunc(region.mipLevel ?? NOTHING));
    const mipW = Math.max(WHOLE, Math.floor(entry.width / SQUARED ** mip));
    const mipH = Math.max(WHOLE, Math.floor(entry.height / SQUARED ** mip));
    const mipBuf = entry.ensureMip(mip, mipW * mipH * entry.depth * entry.bpp);
    copyCpuTextureRegion(mipBuf, region, { mipW, mipH, mipD: entry.depth, bpp: entry.bpp });
    if (desc.kind === "cube" && mip === NOTHING) {
      const origin = region.origin ?? [NOTHING, NOTHING, NOTHING];
      entry.setCubeFace(
        EffNumber.clamp(Math.trunc(origin[Z_OFFSET]), { minimum: 0, maximum: CUBE_FACES - STEP }),
        region.data,
      );
    }
  }

  #resolveById(id: string): Option.Option<HeadlessSampleableTex> {
    const rtTex = this.#rtTexById.get(id);
    if (Predicate.isNotUndefined(rtTex)) {
      return Option.some(rtTex);
    }
    const stored = this.#textures.get(id);
    if (Predicate.isNotUndefined(stored)) {
      return sampleableFromStored(stored);
    }
    return Option.none();
  }

  public resolveSampleable(raw: unknown): Option.Option<HeadlessSampleableTex> {
    if (raw === "tsl_viewport_depth_texture") {
      return this.#viewportDepth;
    }
    if (raw === "tsl_viewport_texture") {
      return this.#viewportColor;
    }
    if (Predicate.isObject(raw) && "id" in raw && Predicate.isString(raw["id"])) {
      const matched = this.#resolveById(raw["id"]);
      if (Option.isSome(matched)) {
        return matched;
      }
    }
    return extractSampleableFromRaw(raw);
  }
}

const runHeadlessDrawHooks = (
  compiled: ReturnType<typeof compileMaterialShaders>,
  item: SceneDrawItem,
  frameId: number,
): SceneDrawItem => {
  for (const upd of compiled.onObjectUpdates) {
    upd({ object: item.sourceObject, frameId });
  }
  if (Option.isSome(item.material.hooks.onBeforeDraw)) {
    item.material.hooks.onBeforeDraw.value({ object: item.sourceObject, frameId });
  }
  return item;
};

const makeHeadlessPixelEvaluator = (
  hook: QuadHookSpec,
  res: ReturnType<typeof collectQuadUniformsAndTex>,
  spec: Readonly<{
    material: MaterialDescriptor;
    state: RendererRuntimeState;
    camera: CameraState;
  }>,
): HeadlessTslFragmentEval => {
  const toneMapping = spec.state.getToneMapping();
  const exposure = spec.state.getToneMappingExposure();
  const camOverrides = {
    cameraPos: [spec.camera.position.x, spec.camera.position.y, spec.camera.position.zz] as const,
    cameraNear: spec.camera.near,
    cameraFar: spec.camera.far,
    cameraViewMatrix: spec.camera.viewMatrix,
    cameraProjectionMatrix: spec.camera.projectionMatrix,
    cameraWorldMatrix: spec.camera.worldMatrix,
  };
  return (frag) => {
    const raw = evalHookAtPixel(hook, res, {
      px: frag.px,
      py: frag.py,
      bounds: {
        minX: 0,
        minY: 0,
        maxX: frag.width,
        maxY: frag.height,
        vpW: frag.width,
        vpH: frag.height,
      },
      overrides: {
        ...camOverrides,
        worldPos: [frag.worldPos.x, frag.worldPos.y, frag.worldPos.zz],
        normal: [frag.normal.x, frag.normal.y, frag.normal.zz],
        uv: [frag.uv.x, frag.uv.y],
      },
    });
    return finalizeHeadlessRgba(
      { red: raw[X_OFFSET], green: raw[Y_OFFSET], blue: raw[Z_OFFSET] },
      raw[W_OFFSET],
      {
        toneMapped: spec.material.toneMapped,
        toneMapping,
        exposure,
      },
    );
  };
};

export const createHeadlessDrawTslSession = (
  spec: Readonly<{
    buffers: HeadlessBuffers;
    pool: HeadlessPoolApi;
    state: RendererRuntimeState;
    camera: CameraState;
  }>,
): HeadlessDrawTslSession => {
  const snapshots = new ViewportSnapshots();
  const ensureSnapshot = (userTextures: readonly Readonly<{ name: string }>[]): void => {
    const kinds = snapshots.missing(userTextures);
    if (kinds.length > NO_ITEMS) {
      spec.pool.recordViewportSnapshot(spec.buffers);
      snapshots.take(kinds);
    }
  };
  return {
    prepareDraw: (item): Option.Option<HeadlessTslFragmentEval> => {
      const hookOpt = pickQuadHook(item.material);
      if (Option.isNone(hookOpt)) {
        return Option.none();
      }
      const compiled = compileMaterialShaders({ material: item.material });
      ensureSnapshot(compiled.userTextures);
      runHeadlessDrawHooks(compiled, item, spec.state.getFrameId());
      const res = collectQuadUniformsAndTex(compiled, {
        exposure: spec.state.getToneMappingExposure(),
        resolveTexture: (raw) => spec.pool.resolveSampleable(raw),
      });
      return Option.some(
        makeHeadlessPixelEvaluator(hookOpt.value, res, {
          material: item.material,
          state: spec.state,
          camera: spec.camera,
        }),
      );
    },
    markDrawn: (depthWrite): void => {
      snapshots.markDrawn(depthWrite);
    },
  };
};
