import { NOTHING, VEC4_SIZE, WHOLE, X_OFFSET, Y_OFFSET, Z_OFFSET } from "@effect-three/numbers";
import { Array as EffArray, Effect, Number as EffNumber, Option, Predicate } from "effect";
import type { Fiber } from "effect";

import { countEnabledPasses } from "#/postprocessing/index.ts";
import { makeBackendService, noopDispatchCompute } from "#/renderer/service-shell.ts";
import { planShadows } from "#/renderer/shadow/index.ts";
import type { ShadowPassEntry } from "#/renderer/shadow/index.ts";
import {
  clearCpuBuffers,
  extractSubRectFloat32,
  extractSubRectUint8,
  flushCpuLinearToBytes,
  isFloatTextureFormat,
  normalizeLightInput,
  quadMaterialFor,
} from "#/renderer/targets/index.ts";
import type { HeadlessCpuBuffers as HeadlessBuffers } from "#/renderer/targets/index.ts";
import type {
  BackendKind,
  CameraState,
  LightDescriptor,
  LightInput,
  MaterialInput,
  RenderTargetHandle,
  TextureFormat,
  ToneMappingKind,
} from "#/types.ts";

import {
  clampPixelRegion,
  collectSceneDrawItems,
  countDrawItemInstances,
  drawnGeometry,
  faceCamera,
  rasterizeDrawItem,
  resolveAlbedoTexture,
} from "./headless-raster.ts";
import type { HeadlessShadowMap, RendererRuntimeState, ShadingEnv } from "./headless-shading.ts";
import {
  createRendererRuntimeState,
  makeTrackedTextureOps,
  mat4Identity,
  mat4Multiply,
  packRgbaBytesToFormatBytes,
  packRgbaFloatToFormatBytes,
} from "./headless-shading.ts";
import {
  HeadlessSurfacePool,
  createHeadlessDrawTslSession,
  normalizeCameraInput,
  readSceneFog,
  renderHeadlessFullscreenQuad,
} from "./headless-surface-pool.ts";
import type {
  CanvasSurface,
  GpuRendererService,
  HeadlessPoolApi,
  PixelReadRegion,
  SceneRenderInput,
} from "./headless-surface-pool.ts";

/** @hime5 effect-three.renderer.headless.post-gain-scale */
const POST_GAIN_SCALE = 0.1;

/** @hime5 effect-three.renderer.headless.config */
export interface HeadlessConfig {
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  readonly toneMapping: ToneMappingKind;
  readonly toneMappingExposure: number;
  readonly alpha?: boolean;
  readonly canvas?: HTMLCanvasElement | OffscreenCanvas | CanvasSurface;
}

const applyPostPassesCpu = (buffers: HeadlessBuffers, input: SceneRenderInput): void => {
  if (
    Predicate.isUndefined(input.postPipeline) ||
    countEnabledPasses(input.postPipeline) === NOTHING
  ) {
    return;
  }
  const len = buffers.width * buffers.height * VEC4_SIZE;
  for (const pass of input.postPipeline.passes) {
    if (pass.enabled) {
      const gain =
        WHOLE + EffNumber.clamp(pass.strength, { minimum: 0, maximum: 2 }) * POST_GAIN_SCALE;
      for (let idx = 0; idx < len; idx += VEC4_SIZE) {
        buffers.linearBuf[idx] = (buffers.linearBuf[idx] ?? NOTHING) * gain;
        buffers.linearBuf[idx + Y_OFFSET] = (buffers.linearBuf[idx + Y_OFFSET] ?? NOTHING) * gain;
        buffers.linearBuf[idx + Z_OFFSET] = (buffers.linearBuf[idx + Z_OFFSET] ?? NOTHING) * gain;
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

/** @hime5 effect-three.renderer.headless.empty-env */
const EMPTY_SHADOW_ENV: ShadingEnv = {
  toneMapping: "none",
  exposure: 1,
  cameraPos: { x: 0, y: 0, zz: 0 },
  cameraNear: 1,
  cameraFar: 1,
  viewMatrix: mat4Identity(),
  fog: Option.none(),
  lights: [],
};

const rasterizeShadowEntry = (
  state: RendererRuntimeState,
  bufs: HeadlessBuffers,
  spec: Readonly<{ entry: ShadowPassEntry; input: SceneRenderInput }>,
): void => {
  const startMs = state.timestampMs();
  bufs.depthBuf.fill(WHOLE);
  const target = {
    width: bufs.width,
    height: bufs.height,
    linearBuf: bufs.linearBuf,
    depthBuf: bufs.depthBuf,
    isWebGlDepth: false,
    env: EMPTY_SHADOW_ENV,
    depthOnly: true,
  };
  for (const item of collectSceneDrawItems(
    { ...spec.input, camera: spec.entry.shadowCamera },
    {
      casters: spec.entry.casters,
      layerMaskOverride: spec.entry.layerMask,
    },
  )) {
    rasterizeDrawItem(item, drawnGeometry(item), {
      viewProj: spec.entry.viewProjection,
      albedoTex: Option.none(),
      target,
    });
  }
  state.recordPassEntry({
    name: "shadow",
    width: bufs.width,
    height: bufs.height,
    startMs,
    deltaMs: state.timestampMs() - startMs,
  });
  spec.entry.markRendered();
};

const flatShadowEntries = (
  state: RendererRuntimeState,
  input: SceneRenderInput,
): readonly ShadowPassEntry[] =>
  EffArray.filter<ShadowPassEntry>(({ face }) => Option.isNone(face))(
    planShadows(state, input, "top-first").entries,
  );

const runHeadlessShadowPasses = (
  state: RendererRuntimeState,
  pool: HeadlessPoolApi,
  input: SceneRenderInput,
): readonly HeadlessShadowMap[] => {
  const maps: HeadlessShadowMap[] = [];
  for (const entry of flatShadowEntries(state, input)) {
    const bufs = pool.getTarget(entry.renderTarget);
    if (entry.needsRender) {
      rasterizeShadowEntry(state, bufs, { entry, input });
    }
    maps.push({
      width: bufs.width,
      height: bufs.height,
      depthBuf: bufs.depthBuf,
      lightSlot: entry.lightSlot,
      shadowMap: entry.shadowMap,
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

const invokeHeadlessRaster = (
  item: ReturnType<typeof collectSceneDrawItems>[number],
  baseCtx: Readonly<{
    viewProj: ReturnType<typeof mat4Multiply>;
    albedoTex: ReturnType<typeof resolveAlbedoTexture>;
    target: HeadlessTarget;
  }>,
  evalOpt: ReturnType<ReturnType<typeof createHeadlessDrawTslSession>["prepareDraw"]>,
): number => {
  const geom = drawnGeometry(item);
  if (Option.isSome(evalOpt)) {
    return rasterizeDrawItem(item, geom, { ...baseCtx, evalTslFragment: evalOpt.value });
  }
  return rasterizeDrawItem(item, geom, baseCtx);
};

type HeadlessTarget = Parameters<typeof rasterizeDrawItem>[2]["target"];

const receiverTarget = (
  target: HeadlessTarget,
  item: ReturnType<typeof collectSceneDrawItems>[number],
): HeadlessTarget => {
  if (item.receiveShadow) {
    return target;
  }
  return { ...target, env: { ...target.env, shadowMaps: [] } };
};

const rasterizeOneHeadlessDraw = (
  item: ReturnType<typeof collectSceneDrawItems>[number],
  spec: Readonly<{
    viewProj: ReturnType<typeof mat4Multiply>;
    input: SceneRenderInput;
    target: HeadlessTarget;
    session: ReturnType<typeof createHeadlessDrawTslSession>;
  }>,
): number => {
  const evalOpt = spec.session.prepareDraw(item);
  const tris = invokeHeadlessRaster(
    item,
    {
      viewProj: spec.viewProj,
      albedoTex: resolveAlbedoTexture(spec.input.textures, item.material.id),
      target: receiverTarget(spec.target, item),
    },
    evalOpt,
  );
  spec.session.markDrawn(item.material.depthWrite);
  return tris;
};

const collectFacingDraws = (
  state: RendererRuntimeState,
  input: SceneRenderInput,
  camera: CameraState,
): ReturnType<typeof collectSceneDrawItems> => {
  const linearOutput = Option.isSome(state.getActiveRenderTarget());
  return EffArray.map(faceCamera(camera))(
    collectSceneDrawItems(input, { linearOutput, order: state.ordering.current() }),
  );
};

const rasterizeHeadlessDraws = (
  buffers: HeadlessBuffers,
  spec: Readonly<{
    state: RendererRuntimeState;
    pool: HeadlessPoolApi;
    input: SceneRenderInput;
    shadowMaps: readonly HeadlessShadowMap[];
  }>,
): Readonly<{ drawCalls: number; triangles: number; instances: number }> => {
  const camera = normalizeCameraInput(spec.input.camera, spec.input.cameraLayers).state;
  const viewProj = mat4Multiply(camera.projectionMatrix, camera.viewMatrix);
  const draws = collectFacingDraws(spec.state, spec.input, camera);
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
      viewMatrix: camera.viewMatrix,
      fog: readSceneFog(spec.input.scene, spec.input.fog),
      lights: normalizeLightsList(spec.input.lights),
      shadowMaps: spec.shadowMaps,
    },
  };
  const session = createHeadlessDrawTslSession({
    buffers,
    pool: spec.pool,
    state: spec.state,
    camera,
  });
  let triangles = 0;
  for (const item of draws) {
    triangles += rasterizeOneHeadlessDraw(item, { viewProj, input: spec.input, target, session });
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
  clearCpuBuffers(buffers, state.clearing.open(state.getActiveRenderTarget(), input));
  const counts = rasterizeHeadlessDraws(buffers, { state, pool, input, shadowMaps });
  applyPostPassesCpu(buffers, input);
  flushCpuLinearToBytes(buffers);
  pool.recordViewportSnapshot(buffers);
  return counts;
};

const resolveRtFormat = (target: RenderTargetHandle): TextureFormat =>
  Option.fromUndefinedOr(target.attachments[X_OFFSET]).pipe(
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
  renderHeadlessFullscreenQuad(surface, quadMaterialFor(spec.target, spec.material), {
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
    alpha: config.alpha,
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

const makeCopyOps = (
  state: RendererRuntimeState,
  pool: HeadlessPoolApi,
): Pick<
  Parameters<typeof makeBackendService>[0],
  "copyFramebufferToTexture" | "writeCubeFace"
> => ({
  writeCubeFace: (target, write) =>
    Effect.sync(() => {
      pool.storeCubeFace(target, write);
    }),
  copyFramebufferToTexture: (texture, region) =>
    Effect.sync(() => {
      const { width, height } = state.drawingBufferSize();
      const drawn = state.getActiveRenderTarget().pipe(
        Option.map((target) => pool.getTarget(target)),
        Option.getOrElse(() => pool.getMain(width, height)),
      );
      pool.storeFrameCopy(texture, drawn, region);
    }),
});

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
    ...makeCopyOps(state, pool),
    renderFullscreenQuad: (target, material) =>
      Effect.sync(() => {
        runHeadlessQuad(state, pool, { target, material });
      }),
  });
};
