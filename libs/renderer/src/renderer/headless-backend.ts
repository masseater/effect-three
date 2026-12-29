import { FOUR, ONE, SIX, TWO, ZERO } from "@effect-three/core/numbers";
import { mat4Multiply } from "@effect-three/math/math";
import { Effect, Number as EffNumber, Option, Predicate } from "effect";
import type { Fiber } from "effect";

import { countEnabledPasses } from "#/postprocessing/index.ts";
import type {
  BackendKind,
  LightDescriptor,
  LightInput,
  MaterialInput,
  RenderTargetHandle,
  TextureFormat,
  TextureInput,
  TextureRegionUpload,
  ToneMappingKind,
} from "#/types.ts";

import {
  buildHeadlessStoredTex,
  bytesPerPixelForFormat,
  clampPixelRegion,
  clearCpuBuffers,
  collectSceneDrawItems,
  collectShadowPassPlan,
  copyCpuTextureRegion,
  countDrawItemInstances,
  createCpuBuffers,
  createRendererRuntimeState,
  currentTimestampMs,
  extractGeometryData,
  extractSubRectFloat32,
  extractSubRectUint8,
  flushCpuLinearToBytes,
  isFloatTextureFormat,
  makeBackendService,
  makeTrackedTextureOps,
  noopDispatchCompute,
  normalizeCameraInput,
  normalizeLightInput,
  normalizeTextureInput,
  packRgbaBytesToFormatBytes,
  packRgbaFloatToFormatBytes,
  rawTextureViewFromBytes,
  registerRenderTargetDisposeListener,
  resolveAlbedoTexture,
  resolveClearRgbaTuple,
  shouldRunShadowPass,
} from "./backend-shared.ts";
import type {
  HeadlessCpuBuffers as HeadlessBuffers,
  HeadlessStoredTex,
  RendererRuntimeState,
  ShadowPassEntry,
} from "./backend-shared.ts";
import { rasterizeDrawItem } from "./headless-raster.ts";
import type { HeadlessShadowMap, ShadingEnv } from "./headless-shading.ts";
import { extractSampleableFromRaw, renderHeadlessFullscreenQuad } from "./headless-tsl-eval.ts";
import type { HeadlessSampleableTex } from "./headless-tsl-eval.ts";
import type {
  CanvasSurface,
  GpuRendererService,
  PixelReadRegion,
  SceneRenderInput,
} from "./scene-types.ts";

/** @hime5 effect-three.renderer.headless.post-gain-scale */
const POST_GAIN_SCALE = 0.1;

/** @hime5 effect-three.renderer.headless.config */
export interface HeadlessConfig {
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  readonly toneMapping: ToneMappingKind;
  readonly toneMappingExposure: number;
  readonly canvas?: HTMLCanvasElement | OffscreenCanvas | CanvasSurface;
}

/** @hime5 effect-three.renderer.headless.pool-api */
interface HeadlessPoolApi {
  readonly getMain: (width: number, height: number) => HeadlessBuffers;
  readonly getTarget: (rt: RenderTargetHandle) => HeadlessBuffers;
  readonly storeTexture: (input: TextureInput) => void;
  readonly storeTextureRegion: (input: TextureInput, region: TextureRegionUpload) => void;
  readonly resolveSampleable: (raw: unknown) => Option.Option<HeadlessSampleableTex>;
}

const applyPostPassesCpu = (buffers: HeadlessBuffers, input: SceneRenderInput): void => {
  if (
    Predicate.isUndefined(input.postPipeline) ||
    countEnabledPasses(input.postPipeline) === ZERO
  ) {
    return;
  }
  const len = buffers.width * buffers.height * FOUR;
  for (const pass of input.postPipeline.passes) {
    if (pass.enabled) {
      const gain =
        ONE + EffNumber.clamp(pass.strength, { minimum: ZERO, maximum: TWO }) * POST_GAIN_SCALE;
      for (let idx = ZERO; idx < len; idx += FOUR) {
        buffers.linearBuf[idx] = (buffers.linearBuf[idx] ?? ZERO) * gain;
        buffers.linearBuf[idx + ONE] = (buffers.linearBuf[idx + ONE] ?? ZERO) * gain;
        buffers.linearBuf[idx + TWO] = (buffers.linearBuf[idx + TWO] ?? ZERO) * gain;
      }
    }
  }
};

const readBuffersForFormat = (
  buffers: HeadlessBuffers,
  format: TextureFormat,
  region?: PixelReadRegion,
): Uint8Array => {
  const clamped = clampPixelRegion(buffers.width, buffers.height, region);
  const pixelCount = clamped.width * clamped.height;
  if (isFloatTextureFormat(format)) {
    return packRgbaFloatToFormatBytes(
      extractSubRectFloat32(buffers.linearBuf, buffers.width, clamped),
      pixelCount,
      format,
    );
  }
  return packRgbaBytesToFormatBytes(
    extractSubRectUint8(buffers.colorBuf, buffers.width, clamped),
    pixelCount,
    format,
  );
};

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

class HeadlessSurfacePool implements HeadlessPoolApi {
  #main: HeadlessBuffers;
  readonly #targets = new Map<string, HeadlessBuffers>();
  readonly #rtTexById = new Map<string, HeadlessSampleableTex>();
  readonly #textures = new Map<string, HeadlessStoredTex>();

  public constructor(width: number, height: number) {
    this.#main = createCpuBuffers(width, height);
  }

  public getMain(width: number, height: number): HeadlessBuffers {
    if (this.#main.width !== width || this.#main.height !== height) {
      this.#main = createCpuBuffers(width, height);
    }
    return this.#main;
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

  public resolveSampleable(raw: unknown): Option.Option<HeadlessSampleableTex> {
    if (Predicate.isObject(raw) && "id" in raw && Predicate.isString(raw["id"])) {
      const rtTex = this.#rtTexById.get(raw["id"]);
      if (Predicate.isNotUndefined(rtTex)) {
        return Option.some(rtTex);
      }
      const stored = this.#textures.get(raw["id"]);
      if (Predicate.isNotUndefined(stored)) {
        return sampleableFromStored(stored);
      }
    }
    return extractSampleableFromRaw(raw);
  }
}

/** @hime5 effect-three.renderer.headless.empty-env */
const EMPTY_SHADOW_ENV: ShadingEnv = {
  toneMapping: "none",
  exposure: ONE,
  cameraPos: { x: ZERO, y: ZERO, zz: ZERO },
  cameraNear: ONE,
  cameraFar: ONE,
  lights: [],
};

const rasterizeShadowEntry = (
  state: RendererRuntimeState,
  bufs: HeadlessBuffers,
  spec: Readonly<{ entry: ShadowPassEntry; input: SceneRenderInput }>,
): void => {
  const startMs = currentTimestampMs();
  bufs.depthBuf.fill(ONE);
  const target = {
    width: bufs.width,
    height: bufs.height,
    linearBuf: bufs.linearBuf,
    depthBuf: bufs.depthBuf,
    isWebGlDepth: spec.entry.shadowCamera.depthMode === "webgl-neg-one-to-one",
    env: EMPTY_SHADOW_ENV,
    depthOnly: true,
  };
  for (const item of collectSceneDrawItems(spec.input, {
    castShadowOnly: true,
    layerMaskOverride: spec.entry.layerMask,
  })) {
    rasterizeDrawItem(item, extractGeometryData(item.geometry), {
      viewProj: spec.entry.lightShadowMatrix,
      albedoTex: Option.none(),
      target,
    });
  }
  state.recordPassEntry({
    name: "shadow",
    width: bufs.width,
    height: bufs.height,
    startMs,
    deltaMs: currentTimestampMs() - startMs,
  });
  spec.entry.markRendered();
};

const runHeadlessShadowPasses = (
  state: RendererRuntimeState,
  pool: HeadlessPoolApi,
  input: SceneRenderInput,
): readonly HeadlessShadowMap[] => {
  if (!shouldRunShadowPass(state, input)) {
    return [];
  }
  const maps: HeadlessShadowMap[] = [];
  for (const entry of collectShadowPassPlan(
    input.lights,
    input.shadowCasters,
    state.shadowTargets,
  )) {
    const bufs = pool.getTarget(entry.renderTarget);
    if (entry.needsRender) {
      rasterizeShadowEntry(state, bufs, { entry, input });
    }
    maps.push({
      width: bufs.width,
      height: bufs.height,
      depthBuf: bufs.depthBuf,
      lightShadowMatrix: entry.lightShadowMatrix,
      isWebGlDepth: entry.shadowCamera.depthMode === "webgl-neg-one-to-one",
    });
  }
  return maps;
};

const resolveHeadlessTarget = (
  state: RendererRuntimeState,
  pool: HeadlessPoolApi,
): HeadlessBuffers => {
  const activeRt = state.getActiveRenderTarget();
  if (Option.isSome(activeRt)) {
    return pool.getTarget(activeRt.value);
  }
  const dims = state.drawingBufferSize();
  return pool.getMain(dims.width, dims.height);
};

const normalizeLightsList = (lights?: readonly LightInput[]): readonly LightDescriptor[] => {
  const out: LightDescriptor[] = [];
  for (const light of lights ?? []) {
    out.push(normalizeLightInput(light));
  }
  return out;
};

const rasterizeHeadlessDraws = (
  buffers: HeadlessBuffers,
  spec: Readonly<{
    state: RendererRuntimeState;
    input: SceneRenderInput;
    shadowMaps: readonly HeadlessShadowMap[];
  }>,
): Readonly<{ drawCalls: number; triangles: number; instances: number }> => {
  const camera = normalizeCameraInput(spec.input.camera, spec.input.cameraLayers).state;
  const viewProj = mat4Multiply(camera.projectionMatrix, camera.viewMatrix);
  const draws = collectSceneDrawItems(spec.input);
  const target = {
    width: buffers.width,
    height: buffers.height,
    linearBuf: buffers.linearBuf,
    depthBuf: buffers.depthBuf,
    isWebGlDepth: camera.depthMode === "webgl-neg-one-to-one",
    env: {
      toneMapping: spec.state.getToneMapping(),
      exposure: spec.state.getToneMappingExposure(),
      cameraPos: camera.position,
      cameraNear: camera.near,
      cameraFar: camera.far,
      lights: normalizeLightsList(spec.input.lights),
      shadowMaps: spec.shadowMaps,
    },
  };
  let triangles = ZERO;
  for (const item of draws) {
    triangles += rasterizeDrawItem(item, extractGeometryData(item.geometry), {
      viewProj,
      albedoTex: resolveAlbedoTexture(spec.input.textures, item.material.id),
      target,
    });
  }
  return { drawCalls: draws.length, triangles, instances: countDrawItemInstances(draws) };
};

const renderHeadlessScene = (
  state: RendererRuntimeState,
  pool: HeadlessPoolApi,
  input: SceneRenderInput,
): Readonly<{ drawCalls: number; triangles: number; instances: number }> => {
  const shadowMaps = runHeadlessShadowPasses(state, pool, input);
  const buffers = resolveHeadlessTarget(state, pool);
  clearCpuBuffers(buffers, resolveClearRgbaTuple(state, input));
  const counts = rasterizeHeadlessDraws(buffers, { state, input, shadowMaps });
  applyPostPassesCpu(buffers, input);
  flushCpuLinearToBytes(buffers);
  return counts;
};

const resolveRtFormat = (target: RenderTargetHandle): TextureFormat =>
  Option.fromUndefinedOr(target.attachments[ZERO]).pipe(
    Option.map((att) => att.format),
    Option.getOrElse(() => target.format),
  );

const runHeadlessQuad = (
  state: RendererRuntimeState,
  pool: HeadlessPoolApi,
  spec: Readonly<{ target: RenderTargetHandle | null; material: MaterialInput }>,
): void => {
  const dims = state.drawingBufferSize();
  let surface = pool.getMain(dims.width, dims.height);
  if (Predicate.isNotNull(spec.target)) {
    surface = pool.getTarget(spec.target);
  }
  renderHeadlessFullscreenQuad(surface, spec.material, {
    viewport: state.getActiveViewport(),
    toneMapping: state.getToneMapping(),
    exposure: state.getToneMappingExposure(),
    frameId: state.getFrameId(),
    resolveTexture: (raw) => pool.resolveSampleable(raw),
  });
};

const buildHeadlessStateInit = (
  backend: BackendKind,
  config: HeadlessConfig,
): Parameters<typeof createRendererRuntimeState>[0] => {
  const base: Parameters<typeof createRendererRuntimeState>[0] = {
    backend,
    width: config.width,
    height: config.height,
    pixelRatio: config.pixelRatio,
    toneMapping: config.toneMapping,
    toneMappingExposure: config.toneMappingExposure,
  };
  if (Predicate.isNotUndefined(config.canvas)) {
    return { ...base, canvas: config.canvas };
  }
  return base;
};

export const createHeadlessRendererService = (
  backend: BackendKind,
  config: HeadlessConfig,
): Effect.Effect<GpuRendererService> => {
  const state = createRendererRuntimeState(buildHeadlessStateInit(backend, config));
  const initDims = state.drawingBufferSize();
  const pool = new HeadlessSurfacePool(initDims.width, initDims.height);
  return makeBackendService({
    backend,
    state,
    renderScene: (input) => Effect.sync(() => renderHeadlessScene(state, pool, input)),
    readPixels: (region) =>
      Effect.sync(() => {
        const dims = state.drawingBufferSize();
        return readBuffersForFormat(pool.getMain(dims.width, dims.height), "rgba8unorm", region);
      }),
    readRenderTargetPixels: (target, region) =>
      Effect.sync(() =>
        readBuffersForFormat(pool.getTarget(target), resolveRtFormat(target), region),
      ),
    dispatchCompute: noopDispatchCompute,
    compileAsync: (shaderSource: string): Effect.Effect<Fiber.Fiber<number>> =>
      Effect.forkChild(Effect.succeed(shaderSource.length)),
    ...makeTrackedTextureOps(
      {
        initTexture: (tex) => {
          pool.storeTexture(tex);
        },
        uploadTextureRegion: (tex, region) => {
          pool.storeTextureRegion(tex, region);
        },
      },
      state,
    ),
    renderFullscreenQuad: (target, material) =>
      Effect.sync(() => {
        runHeadlessQuad(state, pool, { target, material });
      }),
  });
};
