import { FOUR, ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { Effect, Number as EffNumber, Option, Predicate } from "effect";
import type { Fiber, Scope } from "effect";

import { createHeadlessRendererService } from "./headless-backend.ts";
import { RendererError, combineFlags } from "./scene-types.ts";
import type {
  CanvasSurface,
  GpuRendererService,
  RendererConfig,
  SceneRenderInput,
  WebGpuBufferLike,
  WebGpuCommandEncoderLike,
  WebGpuDeviceLike,
  WebGpuPipelineLike,
  WebGpuRenderPassLike,
  WebGpuTextureLike,
} from "./scene-types.ts";
import { collectSceneDrawItems, packSceneLights, resolveAlbedoTexture } from "./scene-utils.ts";
import type { PackedLights, SceneDrawItem } from "./scene-utils.ts";
import { makeBackendService } from "./service-shell.ts";
import { isNativeGpuDevice, wrapNativeGpuDevice } from "./webgpu-native-bridge.ts";
import { executeComputePass, readGpuTexturePixels } from "./webgpu-ops.ts";
import {
  GPU_TEX_COPY_SRC,
  GPU_TEX_RENDER_ATTACHMENT,
  computeGpuViewProj,
  packDrawUniforms,
  packLightUniforms,
  packMaterialUniforms,
} from "./webgpu-pack.ts";
import { createWebGpuTracker } from "./webgpu-resources.ts";
import type { WebGpuResourceTracker } from "./webgpu-resources.ts";

/** @hime5 effect-three.renderer.webgpu.ctx */
interface GpuRenderContext {
  readonly device: WebGpuDeviceLike;
  readonly wrapSwapTexture: (tex: GPUTexture) => WebGpuTextureLike;
  readonly tracker: WebGpuResourceTracker;
  readonly config: RendererConfig;
  readonly format: GPUTextureFormat;
  readonly gpuContext: Option.Option<GPUCanvasContext>;
  readonly canvasOpt: Option.Option<HTMLCanvasElement | OffscreenCanvas | CanvasSurface>;
  readonly fallbackWidth: number;
  readonly fallbackHeight: number;
}

/** @hime5 effect-three.renderer.webgpu.acquired */
interface AcquiredWebGpu {
  readonly device: WebGpuDeviceLike;
  readonly wrapSwapTexture: (tex: GPUTexture) => WebGpuTextureLike;
  readonly gpuContext: Option.Option<GPUCanvasContext>;
  readonly format: GPUTextureFormat;
}

const isGpuCanvasContext = (value: unknown): value is GPUCanvasContext =>
  Predicate.isObject(value) && "configure" in value && "getCurrentTexture" in value;

const currentGpuSize = (ctx: GpuRenderContext): Readonly<{ width: number; height: number }> => {
  if (Option.isSome(ctx.canvasOpt)) {
    const { width, height } = ctx.canvasOpt.value;
    if (width > ZERO && height > ZERO) {
      return { width: Math.max(ONE, Math.trunc(width)), height: Math.max(ONE, Math.trunc(height)) };
    }
  }
  return { width: ctx.fallbackWidth, height: ctx.fallbackHeight };
};

const configureGpuContext = (
  ctx: GPUCanvasContext,
  device: GPUDevice | WebGpuDeviceLike,
  format: GPUTextureFormat,
): void => {
  if (isNativeGpuDevice(device)) {
    ctx.configure({
      device,
      format,
      usage: combineFlags([GPU_TEX_RENDER_ATTACHMENT, GPU_TEX_COPY_SRC]),
      alphaMode: "opaque",
    });
  }
};

const resolveCanvasGpuContext = (
  config: RendererConfig,
  device: GPUDevice | WebGpuDeviceLike,
  format: GPUTextureFormat,
): Option.Option<GPUCanvasContext> => {
  if (Predicate.isNotUndefined(config.gpuContext)) {
    configureGpuContext(config.gpuContext, device, format);
    return Option.some(config.gpuContext);
  }
  if (Predicate.isNotUndefined(config.canvas)) {
    const raw: unknown = config.canvas.getContext("webgpu");
    if (isGpuCanvasContext(raw)) {
      configureGpuContext(raw, device, format);
      return Option.some(raw);
    }
  }
  return Option.none();
};

const readNavigatorGpu = (): Option.Option<GPU> => {
  if (
    typeof navigator !== "undefined" &&
    "gpu" in navigator &&
    Predicate.isNotUndefined(navigator.gpu)
  ) {
    return Option.some(navigator.gpu);
  }
  return Option.none();
};

const acquireOwnedDevice = (
  adapter: GPUAdapter,
): Effect.Effect<GPUDevice, RendererError, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.tryPromise({
      try: () => adapter.requestDevice(),
      catch: (cause) => RendererError.make({ backend: "webgpu", message: String(cause) }),
    }),
    (device) =>
      Effect.sync(() => {
        device.destroy();
      }),
  );

const buildAcquiredWebGpu = (
  config: RendererConfig,
  nativeDevice: GPUDevice,
  format: GPUTextureFormat,
): AcquiredWebGpu => ({
  ...wrapNativeGpuDevice(nativeDevice),
  gpuContext: resolveCanvasGpuContext(config, nativeDevice, format),
  format,
});

const requestBrowserDevice = (
  config: RendererConfig,
): Effect.Effect<Option.Option<AcquiredWebGpu>, RendererError, Scope.Scope> =>
  Effect.gen(function* reqGpu() {
    const gpuOpt = readNavigatorGpu();
    if (Option.isNone(gpuOpt)) {
      return Option.none();
    }
    const gpu = gpuOpt.value;
    const adapter = yield* Effect.tryPromise({
      try: () => gpu.requestAdapter(),
      catch: (cause) => RendererError.make({ backend: "webgpu", message: String(cause) }),
    });
    if (Predicate.isNull(adapter)) {
      return Option.none();
    }
    const nativeDevice = yield* acquireOwnedDevice(adapter);
    const format = config.gpuFormat ?? gpu.getPreferredCanvasFormat();
    return Option.some(buildAcquiredWebGpu(config, nativeDevice, format));
  });

const acquireWebGpu = (
  config: RendererConfig,
): Effect.Effect<Option.Option<AcquiredWebGpu>, RendererError, Scope.Scope> => {
  if (Predicate.isNotUndefined(config.gpuDevice)) {
    const format = config.gpuFormat ?? "rgba8unorm";
    const bridged = wrapNativeGpuDevice(config.gpuDevice);
    return Effect.succeedSome({
      device: bridged.device,
      wrapSwapTexture: bridged.wrapSwapTexture,
      gpuContext: resolveCanvasGpuContext(config, config.gpuDevice, format),
      format,
    });
  }
  return requestBrowserDevice(config);
};

const resolveClearColor = (input: SceneRenderInput): readonly [number, number, number, number] => {
  let red = ZERO;
  let green = ZERO;
  let blue = ZERO;
  if (Predicate.isNotUndefined(input.clearColor)) {
    ({ red, green, blue } = input.clearColor);
  }
  return [red, green, blue, input.clearAlpha ?? ONE];
};

const resolveGpuIndexCount = (item: SceneDrawItem, totalIndices: number): number => {
  if (item.hasExplicitRange) {
    return EffNumber.clamp(totalIndices - item.indexStart, {
      minimum: ZERO,
      maximum: item.indexCount,
    });
  }
  return totalIndices;
};

const buildDrawBindGroup = (
  ctx: GpuRenderContext,
  pipeline: WebGpuPipelineLike,
  spec: Readonly<{
    drawBuf: WebGpuBufferLike;
    matBuf: WebGpuBufferLike;
    lightBuf: WebGpuBufferLike;
    albedoTex: WebGpuTextureLike;
  }>,
): object =>
  ctx.device.createBindGroup({
    layout: pipeline.getBindGroupLayout(ZERO),
    entries: [
      { binding: ZERO, resource: { kind: "buffer", buffer: spec.drawBuf } },
      { binding: ONE, resource: { kind: "buffer", buffer: spec.matBuf } },
      { binding: TWO, resource: { kind: "buffer", buffer: spec.lightBuf } },
      { binding: THREE, resource: { kind: "texture-view", view: spec.albedoTex.createView() } },
      { binding: FOUR, resource: { kind: "sampler", sampler: ctx.tracker.getSampler() } },
    ],
  });

const resolveAlbedoGpuTex = (
  ctx: GpuRenderContext,
  input: SceneRenderInput,
  materialId: string,
): Readonly<{ texture: WebGpuTextureLike; hasAlbedoMap: number }> => {
  const texOpt = resolveAlbedoTexture(input.textures, materialId);
  if (Option.isSome(texOpt)) {
    return { texture: ctx.tracker.getTexture(texOpt.value), hasAlbedoMap: ONE };
  }
  return { texture: ctx.tracker.getWhiteTexture(), hasAlbedoMap: ZERO };
};

const submitDrawCommands = (
  pass: WebGpuRenderPassLike,
  pipeline: WebGpuPipelineLike,
  spec: Readonly<{
    bindGroup: object;
    vertexBuffer: WebGpuBufferLike;
    indexBuffer: WebGpuBufferLike;
    count: number;
    start: number;
  }>,
): number => {
  pass.setPipeline(pipeline);
  pass.setBindGroup(ZERO, spec.bindGroup);
  pass.setVertexBuffer(ZERO, spec.vertexBuffer);
  pass.setIndexBuffer(spec.indexBuffer, "uint32");
  pass.drawIndexed(spec.count, ONE, spec.start, ZERO, ZERO);
  return Math.floor(spec.count / THREE);
};

const encodeGpuDraw = (
  ctx: GpuRenderContext,
  pass: WebGpuRenderPassLike,
  spec: Readonly<{
    slot: number;
    item: SceneDrawItem;
    input: SceneRenderInput;
    viewProj: ReturnType<typeof computeGpuViewProj>;
    lights: PackedLights;
    lightBuf: WebGpuBufferLike;
  }>,
): number => {
  const { slot, item, input } = spec;
  const pipeline = ctx.tracker.getPipeline(item.material, ctx.config.toneMapping, ctx.format);
  const geomBufs = ctx.tracker.getGeometryBuffers(item.geometry);
  const albedo = resolveAlbedoGpuTex(ctx, input, item.material.id);
  const drawBuf = ctx.tracker.writeDrawUniform(
    slot,
    packDrawUniforms(item.modelMatrix, spec.viewProj, input.camera),
  );
  const matBuf = ctx.tracker.writeMaterialUniform(
    slot,
    packMaterialUniforms({
      material: item.material,
      camera: input.camera,
      lights: spec.lights,
      exposure: ctx.config.toneMappingExposure,
      hasAlbedoMap: albedo.hasAlbedoMap,
    }),
  );
  const bindGroup = buildDrawBindGroup(ctx, pipeline, {
    drawBuf,
    matBuf,
    lightBuf: spec.lightBuf,
    albedoTex: albedo.texture,
  });
  return submitDrawCommands(pass, pipeline, {
    bindGroup,
    vertexBuffer: geomBufs.vertexBuffer,
    indexBuffer: geomBufs.indexBuffer,
    count: resolveGpuIndexCount(item, geomBufs.indexCount),
    start: item.indexStart,
  });
};

const activeColorTexture = (
  ctx: GpuRenderContext,
  size: Readonly<{ width: number; height: number }>,
): WebGpuTextureLike => {
  if (Option.isSome(ctx.gpuContext)) {
    return ctx.wrapSwapTexture(ctx.gpuContext.value.getCurrentTexture());
  }
  return ctx.tracker.ensureTargets(size.width, size.height, ctx.format).colorTexture;
};

const beginSceneRenderPass = (
  encoder: WebGpuCommandEncoderLike,
  ctx: GpuRenderContext,
  input: SceneRenderInput,
): WebGpuRenderPassLike => {
  const size = currentGpuSize(ctx);
  const targets = ctx.tracker.ensureTargets(size.width, size.height, ctx.format);
  return encoder.beginRenderPass({
    colorView: activeColorTexture(ctx, size).createView(),
    clearColor: resolveClearColor(input),
    depthView: targets.depthTexture.createView(),
  });
};

const encodeDrawList = (
  ctx: GpuRenderContext,
  pass: WebGpuRenderPassLike,
  spec: Readonly<{
    draws: readonly SceneDrawItem[];
    input: SceneRenderInput;
    lights: PackedLights;
  }>,
): number => {
  const viewProj = computeGpuViewProj(spec.input.camera);
  const lightBuf = ctx.tracker.writeLightUniform(packLightUniforms(spec.lights));
  let triangles = ZERO;
  for (let slot = ZERO; slot < spec.draws.length; slot += ONE) {
    const item = spec.draws[slot];
    if (Predicate.isNotUndefined(item)) {
      triangles += encodeGpuDraw(ctx, pass, {
        slot,
        item,
        input: spec.input,
        viewProj,
        lights: spec.lights,
        lightBuf,
      });
    }
  }
  return triangles;
};

const executeGpuFrame = (
  ctx: GpuRenderContext,
  input: SceneRenderInput,
): Readonly<{ drawCalls: number; triangles: number }> => {
  const draws = collectSceneDrawItems(input);
  const lights = packSceneLights(input.lights);
  const encoder = ctx.device.createCommandEncoder();
  const pass = beginSceneRenderPass(encoder, ctx, input);
  const triangles = encodeDrawList(ctx, pass, { draws, input, lights });
  pass.end();
  ctx.device.queue.submit([encoder.finish()]);
  return { drawCalls: draws.length, triangles };
};

const makeWebGpuService = (ctx: GpuRenderContext): Effect.Effect<GpuRendererService> =>
  makeBackendService({
    backend: "webgpu",
    toneMapping: ctx.config.toneMapping,
    toneMappingExposure: ctx.config.toneMappingExposure,
    renderScene: (input) => Effect.sync(() => executeGpuFrame(ctx, input)),
    readPixels: (region) => {
      const size = currentGpuSize(ctx);
      return readGpuTexturePixels(
        { device: ctx.device, texture: activeColorTexture(ctx, size), ...size },
        region,
      );
    },
    dispatchCompute: (input) =>
      Effect.sync(() => {
        executeComputePass(ctx.device, input);
      }),
    compileAsync: (shaderSource): Effect.Effect<Fiber.Fiber<number>> =>
      Effect.forkChild(
        Effect.sync(() => {
          ctx.device.createShaderModule({ code: shaderSource });
          return shaderSource.length;
        }),
      ),
  });

export const createWebGpuRendererService = (
  config: RendererConfig,
): Effect.Effect<GpuRendererService, RendererError, Scope.Scope> =>
  Effect.gen(function* initWebGpu() {
    const acquiredOpt = yield* acquireWebGpu(config);
    if (Option.isNone(acquiredOpt)) {
      return yield* createHeadlessRendererService("webgpu", config);
    }
    const { device, wrapSwapTexture, gpuContext, format } = acquiredOpt.value;
    const tracker = createWebGpuTracker(device);
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        tracker.dispose();
      }),
    );
    return yield* makeWebGpuService({
      device,
      wrapSwapTexture,
      tracker,
      config,
      format,
      gpuContext,
      canvasOpt: Option.fromUndefinedOr(config.canvas),
      fallbackWidth: Math.max(ONE, Math.round(config.width * config.pixelRatio)),
      fallbackHeight: Math.max(ONE, Math.round(config.height * config.pixelRatio)),
    });
  });
