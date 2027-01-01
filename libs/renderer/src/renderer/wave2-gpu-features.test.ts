import { basicMaterial, standardMaterial } from "@effect-three/shading/materials";
import {
  createDataArrayTexture,
  createDataTextureHandle,
  createDepthTexture,
  createStorageTexture,
} from "@effect-three/shading/textures";
import { cameraLookAt, perspectiveCamera } from "@effect-three/spatial/cameras";
import { boxGeometry, planeGeometry } from "@effect-three/spatial/geometry";
import { meshNode, sceneNode } from "@effect-three/spatial/scene";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Effect, Function as EffFunction, ManagedRuntime, Option, Predicate } from "effect";

import {
  createRenderPipeline,
  tslBloom,
  tslFxaa,
  tslGtao,
  tslPass,
  tslRenderOutput,
} from "#/postprocessing/index.ts";

import { GpuRenderer, createComputePass, headlessBackendLive, webGpuBackendLive } from "./index.ts";
import type { WebGpuDeviceLike } from "./scene-types.ts";

/** @hime5 effect-three.test.wave2-gpu-features.nums */
const FEAT = {
  zero: 0,
  one: 1,
  two: 2,
  four: 4,
  eight: 8,
  pixelBytes: 16,
  size: 32,
  canvasSize: 64,
  ratio: 2,
  fov: 50,
  near: 0.1,
  far: 40,
  camZ: 4,
  dt: 0.016,
  minBuf: 64,
  hdrRed: 2,
  hdrGreen: 1.4,
  hdrBlue: 0.8,
  bloomStrength: 0.6,
  bloomRadius: 0.34,
  bloomThresh: 0.25,
} as const;

/** @hime5 effect-three.test.wave2-gpu-features.authority */
const AUTHORITY =
  "Wave 2 GPU features support texture streaming, region uploads, cached/batched compute dispatches, prewarm draw-ahead, frame/pass profiling, canvas targets, and frame telemetry.";

/** @hime5 effect-three.test.wave2-gpu-features.wgsl */
const COMPUTE_WGSL = "@compute @workgroup_size(1) fn main() {}";

/** @hime5 effect-three.test.wave2-gpu-features.modes */
const MODES = ["webgpu-features", "headless-features"] as const;

type FeatureMode = (typeof MODES)[number];

/** @hime5 effect-three.test.wave2-gpu-features.metrics */
interface FeatureMetricsReader {
  readonly computePipelines: () => number;
  readonly submits: () => number;
  readonly writeTexture: () => number;
  readonly waitIdle: () => number;
}

const buildStubEncoder = (): ReturnType<WebGpuDeviceLike["createCommandEncoder"]> => ({
  beginRenderPass: () => ({
    setPipeline: EffFunction.constVoid,
    setBindGroup: EffFunction.constVoid,
    setVertexBuffer: EffFunction.constVoid,
    setIndexBuffer: EffFunction.constVoid,
    setViewport: EffFunction.constVoid,
    setScissorRect: EffFunction.constVoid,
    draw: EffFunction.constVoid,
    drawIndexed: EffFunction.constVoid,
    end: EffFunction.constVoid,
  }),
  beginComputePass: () => ({
    setPipeline: EffFunction.constVoid,
    setBindGroup: EffFunction.constVoid,
    dispatchWorkgroups: EffFunction.constVoid,
    end: EffFunction.constVoid,
  }),
  copyTextureToBuffer: EffFunction.constVoid,
  finish: () => ({}),
});

const buildStubQueue = (
  bump: (key: "writeTexture" | "submits" | "waitIdle") => void,
): WebGpuDeviceLike["queue"] => ({
  writeBuffer: EffFunction.constVoid,
  writeTexture: (): void => {
    bump("writeTexture");
  },
  submit: (): void => {
    bump("submits");
  },
  onSubmittedWorkDone: (): Promise<void> => {
    bump("waitIdle");
    return Promise.resolve();
  },
  copyExternalImageToTexture: EffFunction.constVoid,
});

const buildStubDeviceObject = (
  bump: (key: "computePipelines" | "writeTexture" | "submits" | "waitIdle") => void,
): WebGpuDeviceLike => ({
  hasTimestampQueries: true,
  adapterInfo: {
    vendor: "stub",
    architecture: "stub",
    description: "stub-features-gpu",
    isFallbackAdapter: false,
  },
  queue: buildStubQueue(bump),
  createShaderModule: () => ({}),
  createBuffer: (desc) => ({
    mapAsync: () => Promise.resolve(),
    getMappedRange: () => new ArrayBuffer(Math.max(FEAT.minBuf, desc.size)),
    unmap: EffFunction.constVoid,
    destroy: EffFunction.constVoid,
  }),
  createTexture: () => ({ createView: () => ({}), destroy: EffFunction.constVoid }),
  createSampler: () => ({}),
  createRenderPipeline: () => ({ getBindGroupLayout: () => ({}) }),
  createRenderPipelineAsync: () => Promise.resolve({ getBindGroupLayout: () => ({}) }),
  createComputePipeline: (): { readonly getBindGroupLayout: () => object } => {
    bump("computePipelines");
    return { getBindGroupLayout: () => ({}) };
  },
  createComputePipelineAsync: (): Promise<{ readonly getBindGroupLayout: () => object }> => {
    bump("computePipelines");
    return Promise.resolve({ getBindGroupLayout: () => ({}) });
  },
  createBindGroup: () => ({}),
  createCommandEncoder: buildStubEncoder,
  destroy: EffFunction.constVoid,
});

const createFeatureStubDevice = (): Readonly<{
  device: WebGpuDeviceLike;
  metrics: FeatureMetricsReader;
}> => {
  const counts = {
    computePipelines: FEAT.zero,
    submits: FEAT.zero,
    writeTexture: FEAT.zero,
    waitIdle: FEAT.zero,
  };
  const bump = (key: keyof typeof counts): void => {
    counts[key] += FEAT.one;
  };
  const metrics: FeatureMetricsReader = {
    computePipelines: () => counts.computePipelines,
    submits: () => counts.submits,
    writeTexture: () => counts.writeTexture,
    waitIdle: () => counts.waitIdle,
  };
  return { device: buildStubDeviceObject(bump), metrics };
};

const buildFeatureSceneInput = (): Parameters<
  Effect.Success<typeof GpuRenderer>["renderScene"]
>[0] => ({
  scene: sceneNode({
    id: "feat-scene",
    children: [meshNode({ id: "feat-box", geometry: boxGeometry({}), materialId: "m1" })],
  }),
  camera: cameraLookAt(
    perspectiveCamera({
      fovDegrees: FEAT.fov,
      aspect: FEAT.one,
      near: FEAT.near,
      far: FEAT.far,
      position: { x: FEAT.zero, y: FEAT.zero, zz: FEAT.camZ },
    }),
    { x: FEAT.zero, y: FEAT.zero, zz: FEAT.zero },
  ),
  materials: { m1: standardMaterial({ id: "m1" }) },
});

const uploadAllFeatureTextures = (
  ren: Effect.Success<typeof GpuRenderer>,
  storageTex: ReturnType<typeof createStorageTexture>,
): Effect.Effect<void> =>
  Effect.gen(function* initTex() {
    const dataTex = createDataTextureHandle({
      data: new Uint8Array(FEAT.pixelBytes),
      width: FEAT.two,
      height: FEAT.two,
    });
    const arrTex = createDataArrayTexture({
      data: new Uint8Array(FEAT.pixelBytes * FEAT.two),
      width: FEAT.two,
      height: FEAT.two,
      depth: FEAT.two,
    });
    const depthTex = createDepthTexture({
      width: FEAT.four,
      height: FEAT.four,
      compareFunction: "less-equal",
    });
    for (const tex of [dataTex, arrTex, storageTex, depthTex]) {
      yield* ren.initTexture(tex);
    }
    yield* ren.uploadTextureRegion(dataTex, {
      origin: [FEAT.zero, FEAT.zero, FEAT.zero],
      size: [FEAT.two, FEAT.two, FEAT.one],
      data: new Uint8Array(FEAT.pixelBytes),
      bytesPerRow: FEAT.eight,
    });
    for (const tex of [dataTex, arrTex, depthTex]) {
      tex.dispose();
    }
  });

const buildComputePassBatch = (
  storageTex: ReturnType<typeof createStorageTexture>,
): readonly ReturnType<typeof createComputePass>[] => {
  const passA = createComputePass({
    wgsl: COMPUTE_WGSL,
    dispatchSize: [FEAT.one, FEAT.one, FEAT.one],
    bindings: [{ kind: "storage-texture", binding: FEAT.zero, texture: storageTex }],
  });
  const passB = createComputePass({
    wgsl: COMPUTE_WGSL,
    dispatchSize: [FEAT.two, FEAT.one, FEAT.one],
  });
  const disposedPass = createComputePass({
    wgsl: COMPUTE_WGSL,
    dispatchSize: [FEAT.one, FEAT.one, FEAT.one],
  });
  disposedPass.dispose();
  return [passA, passB, disposedPass];
};

const checkComputeBatchAndStreaming = (
  ren: Effect.Success<typeof GpuRenderer>,
  metrics: FeatureMetricsReader,
): Effect.Effect<boolean> =>
  Effect.gen(function* runComputeChecks() {
    const storageTex = createStorageTexture({
      width: FEAT.four,
      height: FEAT.four,
      format: "rgba8unorm",
    });
    yield* uploadAllFeatureTextures(ren, storageTex);
    const batch = buildComputePassBatch(storageTex);
    const submitsBefore = metrics.submits();
    yield* ren.dispatchComputeBatch(batch);
    yield* ren.dispatchCompute({
      wgsl: COMPUTE_WGSL,
      workgroups: [FEAT.one, FEAT.one, FEAT.one],
    });
    storageTex.dispose();
    return (
      metrics.computePipelines() === FEAT.one &&
      metrics.submits() === submitsBefore + FEAT.two &&
      metrics.writeTexture() >= FEAT.two
    );
  });

const checkCanvasSizingControls = (
  ren: Effect.Success<typeof GpuRenderer>,
): Effect.Effect<boolean> =>
  Effect.gen(function* runCanvasSize() {
    const canvasT = yield* ren.createCanvasTarget({
      width: FEAT.canvasSize,
      height: FEAT.canvasSize,
      getContext: () => Option.getOrNull(Option.none()),
    });
    yield* ren.setCanvasTarget(canvasT);
    const gotCanvas = yield* ren.getCanvasTarget;
    yield* ren.setSize(FEAT.size, FEAT.size, false);
    yield* ren.setPixelRatio(FEAT.ratio);
    const bufDims = yield* ren.getDrawingBufferSize;
    yield* ren.setClearColor({ red: FEAT.zero, green: FEAT.zero, blue: FEAT.one }, FEAT.one);
    yield* ren.setToneMapping("neutral", FEAT.one);
    return Option.isSome(gotCanvas) && bufDims.width === FEAT.size * FEAT.ratio;
  });

const checkCanvasAndFrameApi = (ren: Effect.Success<typeof GpuRenderer>): Effect.Effect<boolean> =>
  Effect.gen(function* runFrameChecks() {
    yield* ren.setFrameAutoUpdate(false);
    const manualFrame = yield* ren.updateFrame(FEAT.dt);
    const frameInfo = yield* ren.getFrameInfo;
    yield* ren.waitForGpuIdle;
    const canvasOk = yield* checkCanvasSizingControls(ren);
    return manualFrame > FEAT.zero && frameInfo.resourceLog.length > FEAT.zero && canvasOk;
  });

const checkPrewarmAndProfiling = (
  ren: Effect.Success<typeof GpuRenderer>,
  sceneInput: Parameters<Effect.Success<typeof GpuRenderer>["renderScene"]>[0],
): Effect.Effect<boolean> =>
  Effect.gen(function* runProfileChecks() {
    let inspCount: number = FEAT.zero;
    yield* ren.setInspector({
      beginRender: () => {
        inspCount += FEAT.one;
      },
      finishRender: () => {
        inspCount += FEAT.one;
      },
    });
    const profiled = yield* ren.profileFrame(ren.renderScene(sceneInput));
    const passProf = yield* ren.profilePasses(ren.renderScene(sceneInput));
    const drawnFlags: boolean[] = [];
    yield* ren.sketchPipelines(() => ren.renderScene(sceneInput).pipe(Effect.asVoid));
    yield* ren.drawAhead((drawn) =>
      Effect.sync(() => {
        drawnFlags.push(drawn);
      }),
    );
    yield* ren.finishDraws;
    return (
      inspCount >= FEAT.four &&
      profiled.profile.passes.length >= FEAT.one &&
      passProf.passes.length >= FEAT.one &&
      drawnFlags.length === FEAT.two &&
      drawnFlags[FEAT.zero] === false &&
      drawnFlags[FEAT.one] === true
    );
  });

const runWebGpuFeatureBody = (
  metrics: FeatureMetricsReader,
): Effect.Effect<boolean, never, GpuRenderer> =>
  Effect.gen(function* body() {
    const ren = yield* GpuRenderer;
    const sceneInput = buildFeatureSceneInput();
    const compOk = yield* checkComputeBatchAndStreaming(ren, metrics);
    const profOk = yield* checkPrewarmAndProfiling(ren, sceneInput);
    const canvasOk = yield* checkCanvasAndFrameApi(ren);
    const info = yield* ren.getBackendInfo;
    return (
      compOk &&
      profOk &&
      canvasOk &&
      info.isWebGpu &&
      info.hasTimestampQueries &&
      metrics.waitIdle() === FEAT.one
    );
  });

const sumRgbBytes = (pixels: Uint8Array): number => {
  let total: number = FEAT.zero;
  for (let idx: number = FEAT.zero; idx < pixels.length; idx += FEAT.four) {
    total +=
      (pixels[idx] ?? FEAT.zero) +
      (pixels[idx + FEAT.one] ?? FEAT.zero) +
      (pixels[idx + FEAT.two] ?? FEAT.zero);
  }
  return total;
};

const makePostPassNode = (): ReturnType<typeof tslPass> => {
  const quad = planeGeometry({ width: FEAT.eight, height: FEAT.eight });
  const hdr = basicMaterial({
    id: "hdr",
    color: { red: FEAT.hdrRed, green: FEAT.hdrGreen, blue: FEAT.hdrBlue },
  });
  const scene = sceneNode({
    id: "hl-post-scene",
    children: [meshNode({ id: "quad", geometry: quad, materialId: "hdr" })],
  });
  return tslPass(scene, buildFeatureSceneInput().camera, {
    format: "rgba16float",
    materials: { hdr },
  });
};

const buildPostPipeline = (
  ren: Effect.Success<typeof GpuRenderer>,
): Readonly<{ pipeline: ReturnType<typeof createRenderPipeline>; disposeAll: () => boolean }> => {
  const passNode = makePostPassNode();
  const gtao = tslGtao(
    passNode.getTextureNode("depth"),
    Option.getOrNull(Option.none()),
    passNode.camera,
  );
  const bloom = tslBloom(passNode.getTextureNode("output"), {
    strength: FEAT.bloomStrength,
    radius: FEAT.bloomRadius,
    threshold: FEAT.bloomThresh,
  });
  const outNode = tslRenderOutput(passNode.add(bloom).mul(gtao.getTextureNode().red), {
    toneMapping: "neutral",
  });
  const fxaa = tslFxaa(outNode);
  const pipeline = createRenderPipeline(ren, fxaa, { outputColorTransform: false });
  return {
    pipeline,
    disposeAll: (): boolean => {
      for (const item of [passNode, gtao, bloom, fxaa, pipeline]) {
        item.dispose();
      }
      return passNode.renderTarget.disposed && bloom.renderTarget.disposed && pipeline.disposed;
    },
  };
};

const checkHeadlessPostGraph = (ren: Effect.Success<typeof GpuRenderer>): Effect.Effect<boolean> =>
  Effect.gen(function* runPost() {
    const chain = buildPostPipeline(ren);
    yield* chain.pipeline.render;
    const px = yield* ren.readPixels({
      x: FEAT.zero,
      y: FEAT.zero,
      width: FEAT.size,
      height: FEAT.size,
    });
    return sumRgbBytes(px) > FEAT.zero && chain.disposeAll();
  });

const runHeadlessFeatureBody = (): Effect.Effect<boolean, never, GpuRenderer> =>
  Effect.gen(function* body() {
    const ren = yield* GpuRenderer;
    const sceneInput = buildFeatureSceneInput();
    const storageTex = createStorageTexture({
      width: FEAT.four,
      height: FEAT.four,
      format: "rgba8unorm",
    });
    yield* uploadAllFeatureTextures(ren, storageTex);
    const postOk = yield* checkHeadlessPostGraph(ren);
    const profOk = yield* checkPrewarmAndProfiling(ren, sceneInput);
    const canvasOk = yield* checkCanvasAndFrameApi(ren);
    const info = yield* ren.getBackendInfo;
    storageTex.dispose();
    return postOk && profOk && canvasOk && info.isEmulated;
  });

const runFeatureMode = (mode: FeatureMode): Effect.Effect<boolean> =>
  Effect.gen(function* execMode() {
    if (mode === "webgpu-features") {
      const { device, metrics } = createFeatureStubDevice();
      const rt = ManagedRuntime.make(
        webGpuBackendLive({ width: FEAT.size, height: FEAT.size, gpuDevice: device }),
      );
      const ok = yield* Effect.promise(() => rt.runPromise(runWebGpuFeatureBody(metrics)));
      yield* Effect.promise(() => rt.dispose());
      return ok;
    }
    const rt = ManagedRuntime.make(headlessBackendLive({ width: FEAT.size, height: FEAT.size }));
    const ok = yield* Effect.promise(() => rt.runPromise(runHeadlessFeatureBody()));
    yield* Effect.promise(() => rt.dispose());
    return ok;
  });

const checkFeatureObs = (observations: readonly Observation[], expected: boolean): Verdict => {
  let actual: unknown = false;
  for (const item of observations) {
    if (item.checkpoint === "featuresOk") {
      actual = item.value;
    }
  }
  if (!Predicate.isBoolean(actual) || actual !== expected) {
    return Option.fromUndefinedOr(differs("featuresOk", "featuresOk", actual, expected)).pipe(
      Option.getOrElse(() => pass),
    );
  }
  return pass;
};

oracleProperty({
  id: "effect-three.renderer.wave2-gpu-features",
  owns: [
    "src/renderer/canvas-targets.ts#createComputePass",
    "src/renderer/prewarm.ts#createPrewarmController",
  ],
  law: {
    statement: AUTHORITY,
    authority: AUTHORITY,
    limits: "Texture streaming, compute batching, prewarm, profiling, and canvas target controls.",
  },
  histories: MODES,
  model: () => ({ featuresOk: true }),
  driver: (mode, observe) =>
    Effect.runPromise(
      runFeatureMode(mode).pipe(
        Effect.tap((ok) =>
          Effect.sync(() => {
            observe("featuresOk", ok);
          }),
        ),
        Effect.asVoid,
      ),
    ),
  check: (_mode, observations, expected) => checkFeatureObs(observations, expected.featuresOk),
});
