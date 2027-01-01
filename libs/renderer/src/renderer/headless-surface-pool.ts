import { ONE, SIX, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { Number as EffNumber, Option, Predicate } from "effect";

import type {
  CameraState,
  MaterialDescriptor,
  RenderTargetHandle,
  TextureInput,
  TextureRegionUpload,
} from "#/types.ts";

import {
  buildHeadlessStoredTex,
  bytesPerPixelForFormat,
  copyCpuTextureRegion,
  createCpuBuffers,
  normalizeTextureInput,
  rawTextureViewFromBytes,
  registerRenderTargetDisposeListener,
} from "./backend-shared.ts";
import type {
  HeadlessCpuBuffers as HeadlessBuffers,
  HeadlessStoredTex,
  RendererRuntimeState,
  SceneDrawItem,
} from "./backend-shared.ts";
import type { HeadlessTslFragmentEval } from "./headless-raster.ts";
import { finalizeHeadlessRgba } from "./headless-shading.ts";
import { collectQuadUniformsAndTex } from "./headless-tsl-cache.ts";
import { evalHookAtPixel, extractSampleableFromRaw, pickQuadHook } from "./headless-tsl-eval.ts";
import type { HeadlessSampleableTex, QuadHookSpec } from "./headless-tsl-eval.ts";
import { compileMaterialShaders } from "./material-shaders.ts";
import { inspectViewportTexNeeds } from "./material-tsl-aliases.ts";

export { renderHeadlessFullscreenQuad } from "./headless-tsl-eval.ts";

/** @hime5 effect-three.renderer.headless-pool.api */
export interface HeadlessPoolApi {
  readonly getMain: (width: number, height: number) => HeadlessBuffers;
  readonly getTarget: (rt: RenderTargetHandle) => HeadlessBuffers;
  readonly storeTexture: (input: TextureInput) => void;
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
  if (faces.length > ZERO) {
    return Option.some({
      width: stored.width,
      height: stored.height,
      depth: SIX,
      format: stored.format,
      cubeFaces: faces,
    });
  }
  const mip0 = stored.getMip(ZERO);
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
      depth: ONE,
      format: "rgba16float",
      linearBuf: new Float32Array(bufs.linearBuf),
    });
    this.#viewportDepth = Option.some({
      width: bufs.width,
      height: bufs.height,
      depth: ONE,
      format: "depth24plus",
      depthBuf: new Float32Array(bufs.depthBuf),
    });
  }

  #registerRtSampleables(rt: RenderTargetHandle, bufs: HeadlessBuffers): void {
    const colorSample: HeadlessSampleableTex = {
      width: bufs.width,
      height: bufs.height,
      depth: ONE,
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
        depth: ONE,
        format: rt.depthTexture.value.format,
        depthBuf: bufs.depthBuf,
      };
      this.#rtTexById.set(`${rt.id}-depth`, depthSample);
      this.#rtTexById.set(rt.depthTexture.value.id, depthSample);
    }
  }

  #releaseRt(rt: RenderTargetHandle): void {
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

  public getTarget(rt: RenderTargetHandle): HeadlessBuffers {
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

  public storeTextureRegion(input: TextureInput, region: TextureRegionUpload): void {
    const desc = normalizeTextureInput(input);
    const entry = this.#textures.getOrInsertComputed(desc.id, () =>
      buildHeadlessStoredTex(input, bytesPerPixelForFormat),
    );
    const mip = Math.max(ZERO, Math.trunc(region.mipLevel ?? ZERO));
    const mipW = Math.max(ONE, Math.floor(entry.width / TWO ** mip));
    const mipH = Math.max(ONE, Math.floor(entry.height / TWO ** mip));
    const mipBuf = entry.ensureMip(mip, mipW * mipH * entry.depth * entry.bpp);
    copyCpuTextureRegion(mipBuf, region, { mipW, mipH, mipD: entry.depth, bpp: entry.bpp });
    if (desc.kind === "cube" && mip === ZERO) {
      const origin = region.origin ?? [ZERO, ZERO, ZERO];
      entry.setCubeFace(
        EffNumber.clamp(Math.trunc(origin[TWO]), { minimum: ZERO, maximum: SIX - ONE }),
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
): void => {
  for (const upd of compiled.onObjectUpdates) {
    upd({ object: item.sourceObject, frameId });
  }
  if (Option.isSome(item.material.hooks.onBeforeDraw)) {
    item.material.hooks.onBeforeDraw.value({ object: item.sourceObject, frameId });
  }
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
        minX: ZERO,
        minY: ZERO,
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
    return finalizeHeadlessRgba({ red: raw[ZERO], green: raw[ONE], blue: raw[TWO] }, raw[THREE], {
      toneMapped: spec.material.toneMapped,
      toneMapping,
      exposure,
    });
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
  let colorSnapValid = false;
  let depthSnapValid = false;
  const ensureSnapshot = (userTextures: readonly Readonly<{ name: string }>[]): void => {
    const needs = inspectViewportTexNeeds(userTextures);
    if ((needs.color && !colorSnapValid) || (needs.depth && !depthSnapValid)) {
      spec.pool.recordViewportSnapshot(spec.buffers);
      colorSnapValid = true;
      depthSnapValid = true;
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
      colorSnapValid = false;
      if (depthWrite) {
        depthSnapValid = false;
      }
    },
  };
};
