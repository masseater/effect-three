import { createDirectionalShadowCaster } from "@effect-three/shading/lights";
import {
  createNodeMaterial,
  lineBasicMaterial,
  standardMaterial,
} from "@effect-three/shading/materials";
import { createPerspectiveCameraHandle } from "@effect-three/spatial/cameras";
import {
  boxGeometry,
  createBufferAttribute,
  createBufferGeometryHandle,
} from "@effect-three/spatial/geometry";
import {
  createInstancedMeshHandle,
  createLod,
  createMesh,
  createMultiDrawMesh,
  createSceneHandle,
} from "@effect-three/spatial/scene";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Effect, Function as EffFunction, ManagedRuntime, Option, Predicate } from "effect";

import type { DeviceLostInfo } from "./contract.ts";
import {
  GpuRenderer,
  computeLightShadowMatrix,
  createRenderTarget,
  headlessBackendLive,
  webGpuBackendLive,
} from "./index.ts";
import type { WebGpuBufferLike, WebGpuDeviceLike, WebGpuTextureLike } from "./scene-input/index.ts";

/** @hime5 effect-three.test.wave2-runtime.nums */
const PROBE = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  six: 6,
  eight: 8,
  sixteen: 16,
  size: 32,
  shadowSize: 64,
  fov: 50,
  near: 0.1,
  far: 50,
  camZ: 4,
  dt: 0.016,
  minBuf: 64,
} as const;

/** @hime5 effect-three.test.wave2-runtime.authority */
const AUTHORITY =
  "Wave 2 renderer executes instancing, multi-draw, line-list, LOD, onBeforeRender, shadows, MRT render targets, fullscreen quads, PMREM, and device-lost callbacks on WebGPU and headless backends.";

/** @hime5 effect-three.test.wave2-runtime.scenarios */
const SCENARIOS = ["webgpu", "headless"] as const;

type RuntimeScenario = (typeof SCENARIOS)[number];

/** @hime5 effect-three.test.wave2-runtime.counters */
interface SpyGpuCounters {
  readonly inc: (name: string, val?: number) => void;
  readonly get: (name: string) => number;
  readonly recordMaxInstance: (count: number) => void;
}

const makeSpyCounters = (): SpyGpuCounters => {
  const map = new Map<string, number>();
  return {
    inc: (name: string, val = PROBE.one): void => {
      map.set(name, (map.get(name) ?? PROBE.zero) + val);
    },
    get: (name: string): number => map.get(name) ?? PROBE.zero,
    recordMaxInstance: (count: number): void => {
      map.set("maxInst", Math.max(map.get("maxInst") ?? PROBE.zero, count));
    },
  };
};

const makeSpyBuffer = (byteLength: number): WebGpuBufferLike => ({
  mapAsync: () => Promise.resolve(),
  getMappedRange: () => new ArrayBuffer(Math.max(PROBE.minBuf, byteLength)),
  unmap: EffFunction.constVoid,
  destroy: EffFunction.constVoid,
});

const makeSpyTexture = (): WebGpuTextureLike => ({
  createView: () => ({}),
  destroy: EffFunction.constVoid,
});

const buildSpyCommandEncoder = (
  counters: SpyGpuCounters,
): ReturnType<WebGpuDeviceLike["createCommandEncoder"]> => ({
  beginRenderPass: () => ({
    setPipeline: EffFunction.constVoid,
    setBindGroup: EffFunction.constVoid,
    setVertexBuffer: EffFunction.constVoid,
    setIndexBuffer: EffFunction.constVoid,
    setViewport: (): void => {
      counters.inc("viewport");
    },
    setScissorRect: (): void => {
      counters.inc("scissor");
    },
    draw: (): void => {
      counters.inc("draw");
    },
    drawIndexed: (...args): void => {
      counters.inc("drawIndexed");
      counters.recordMaxInstance(args[PROBE.one] ?? PROBE.one);
    },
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

const buildSpyQueue = (counters: SpyGpuCounters): WebGpuDeviceLike["queue"] => ({
  writeBuffer: (): void => {
    counters.inc("writeBuffer");
  },
  writeTexture: (): void => {
    counters.inc("writeTexture");
  },
  submit: (): void => {
    counters.inc("submits");
  },
  onSubmittedWorkDone: (): Promise<void> => Promise.resolve(),
  copyExternalImageToTexture: EffFunction.constVoid,
});

const createSpyWebGpuDevice = (
  lostPromise: Promise<DeviceLostInfo>,
): Readonly<{ device: WebGpuDeviceLike; counters: SpyGpuCounters }> => {
  const counters = makeSpyCounters();
  const device: WebGpuDeviceLike = {
    lost: lostPromise,
    hasTimestampQueries: true,
    adapterInfo: {
      vendor: "mock",
      architecture: "mock",
      description: "mock-gpu",
      isFallbackAdapter: false,
    },
    queue: buildSpyQueue(counters),
    createShaderModule: () => ({}),
    createBuffer: (desc) => makeSpyBuffer(desc.size),
    createTexture: makeSpyTexture,
    createSampler: () => ({}),
    createRenderPipeline: () => {
      counters.inc("renderPipelines");
      return { getBindGroupLayout: () => ({}) };
    },
    createRenderPipelineAsync: () => {
      counters.inc("asyncRenderPipelines");
      return Promise.resolve({ getBindGroupLayout: () => ({}) });
    },
    createComputePipeline: () => ({ getBindGroupLayout: () => ({}) }),
    createBindGroup: () => ({}),
    createCommandEncoder: () => buildSpyCommandEncoder(counters),
    destroy: EffFunction.constVoid,
  };
  return { device, counters };
};

const addMutableMeshes = (
  scene: ReturnType<typeof createSceneHandle>,
  geom: ReturnType<typeof createBufferGeometryHandle>,
  onBefore: () => void,
): void => {
  const mat = createNodeMaterial({ id: "node-m" });
  const mesh = createMesh(geom, mat);
  mesh.castShadow = true;
  mesh.setBeforeRender(Option.some(onBefore));
  const lod = createLod();
  lod.addLevel(mesh, PROBE.zero);
  scene.add(lod);
  scene.add(createInstancedMeshHandle(geom, mat, { maxCount: PROBE.four }));
  scene.add(
    createMultiDrawMesh(geom, mat, {
      maxDraws: PROBE.four,
      ranges: [
        { start: PROBE.zero, count: PROBE.six, instanceCount: PROBE.one, visible: true },
        { start: PROBE.six, count: PROBE.six, instanceCount: PROBE.two, visible: true },
      ],
    }),
  );
  scene.add(createMesh(geom, lineBasicMaterial({ id: "line-m" })));
};

const createWave2Camera = (): ReturnType<typeof createPerspectiveCameraHandle> => {
  const camera = createPerspectiveCameraHandle({
    fov: PROBE.fov,
    aspect: PROBE.one,
    near: PROBE.near,
    far: PROBE.far,
  });
  camera.position.set(PROBE.zero, PROBE.zero, PROBE.camZ);
  camera.lookAt({ x: PROBE.zero, y: PROBE.zero, zz: PROBE.zero });
  return camera;
};

const buildMutableWave2Scene = (): Readonly<{
  scene: ReturnType<typeof createSceneHandle>;
  camera: ReturnType<typeof createPerspectiveCameraHandle>;
  extraAttr: ReturnType<typeof createBufferAttribute>;
  getBeforeCalls: () => number;
  shadowCaster: ReturnType<typeof createDirectionalShadowCaster>;
}> => {
  const scene = createSceneHandle({ name: "w2-scene" });
  const geom = createBufferGeometryHandle(
    boxGeometry({ width: PROBE.one, height: PROBE.one, depth: PROBE.one }),
  );
  const extraAttr = createBufferAttribute(
    new Float32Array(PROBE.sixteen * PROBE.three),
    PROBE.three,
  );
  geom.setAttribute("aExtra", extraAttr);
  let beforeCalls: number = PROBE.zero;
  addMutableMeshes(scene, geom, () => {
    beforeCalls += PROBE.one;
  });
  const shadowCaster = createDirectionalShadowCaster({
    id: "sun",
    autoUpdate: false,
    mapSize: { width: PROBE.shadowSize, height: PROBE.shadowSize },
  });
  return {
    scene,
    camera: createWave2Camera(),
    extraAttr,
    getBeforeCalls: () => beforeCalls,
    shadowCaster,
  };
};

const buildMrtRenderTarget = (): ReturnType<typeof createRenderTarget> => {
  const rt = createRenderTarget({
    width: PROBE.size,
    height: PROBE.size,
    attachments: [
      { name: "output", format: "rgba8unorm", blendMode: "material" },
      { name: "normal", format: "rgba8unorm", blendMode: "none" },
    ],
  });
  rt.setSize(PROBE.shadowSize, PROBE.shadowSize);
  return rt;
};

const verifyPmremAndReset = Effect.fn(function* verifyPmremAndReset(
  ren: Effect.Success<typeof GpuRenderer>,
  rt: ReturnType<typeof createRenderTarget>,
  input: Parameters<Effect.Success<typeof GpuRenderer>["renderScene"]>[0],
): Effect.fn.Return<boolean> {
  const rtPixels = yield* ren.readRenderTargetPixels(rt);
  yield* ren.renderFullscreenQuad(rt, standardMaterial({ id: "quad-mat" }));
  const pmrem = yield* ren.pmremFromScene(input, { size: PROBE.size, sigma: PROBE.dt });
  yield* ren.setViewport(Option.getOrNull(Option.none()));
  yield* ren.setRenderTarget(Option.getOrNull(Option.none()));
  const clearedRt = yield* ren.getRenderTarget;
  rt.dispose();
  return (
    rtPixels.length === PROBE.shadowSize * PROBE.shadowSize * PROBE.four &&
    pmrem.texture.faces.length === PROBE.six &&
    pmrem.texture.mipLevelCount > PROBE.one &&
    Option.isNone(clearedRt) &&
    rt.disposed
  );
});

const renderShadowAndUpdateAttr = Effect.fn(function* renderShadowAndUpdateAttr(
  ren: Effect.Success<typeof GpuRenderer>,
  sceneData: ReturnType<typeof buildMutableWave2Scene>,
  input: Parameters<Effect.Success<typeof GpuRenderer>["renderScene"]>[0],
): Effect.fn.Return<number> {
  const stats1 = yield* ren.renderScene(input);
  sceneData.extraAttr.addUpdateRange(PROBE.zero, PROBE.six);
  sceneData.extraAttr.needsUpdate = true;
  yield* ren.renderScene(input);
  return stats1.drawCalls;
});

const verifyTargetsShadowsAndPmrem = Effect.fn(function* verifyTargetsShadowsAndPmrem(
  ren: Effect.Success<typeof GpuRenderer>,
  counters: SpyGpuCounters,
  sceneData: ReturnType<typeof buildMutableWave2Scene>,
): Effect.fn.Return<boolean> {
  const rt = buildMrtRenderTarget();
  yield* ren.setShadowMapEnabled(true);
  yield* ren.setRenderTarget(rt);
  yield* ren.setViewport({ x: PROBE.zero, y: PROBE.zero, width: PROBE.size, height: PROBE.size });
  const input = {
    scene: sceneData.scene,
    camera: sceneData.camera,
    materials: {},
    shadowCasters: [sceneData.shadowCaster],
  };
  const writesBefore = counters.get("writeBuffer");
  const drawCalls = yield* renderShadowAndUpdateAttr(ren, sceneData, input);
  const pmremOk = yield* verifyPmremAndReset(ren, rt, input);
  const mat = computeLightShadowMatrix(sceneData.shadowCaster);
  return (
    drawCalls >= PROBE.four &&
    !sceneData.shadowCaster.needsUpdate &&
    counters.get("maxInst") >= PROBE.four &&
    counters.get("viewport") >= PROBE.one &&
    counters.get("scissor") >= PROBE.one &&
    counters.get("writeBuffer") > writesBefore &&
    Number.isFinite(mat[PROBE.zero]) &&
    pmremOk &&
    sceneData.getBeforeCalls() >= PROBE.two
  );
});

const runGpuProgramBody = Effect.fn(function* runGpuProgramBody(
  counters: SpyGpuCounters,
  lostPromise: Promise<DeviceLostInfo>,
): Effect.fn.Return<boolean, never, GpuRenderer> {
  const ren = yield* GpuRenderer;
  let lostReason = "";
  const unsub = yield* ren.onDeviceLost((info) => {
    lostReason = info.reason;
  });
  const sceneData = buildMutableWave2Scene();
  const coreOk = yield* verifyTargetsShadowsAndPmrem(ren, counters, sceneData);
  yield* Effect.promise(() => lostPromise);
  yield* Effect.yieldNow;
  unsub();
  return coreOk && lostReason === "destroyed";
});

const runWebGpuRuntimeSuite = Effect.fn(
  function* runWebGpuRuntimeSuite(): Effect.fn.Return<boolean> {
    const lostPromise = Promise.resolve<DeviceLostInfo>({ reason: "destroyed", message: "test" });
    const { device, counters } = createSpyWebGpuDevice(lostPromise);
    const rt = ManagedRuntime.make(
      webGpuBackendLive({ width: PROBE.size, height: PROBE.size, gpuDevice: device }),
    );
    const ok = yield* Effect.promise(() => rt.runPromise(runGpuProgramBody(counters, lostPromise)));
    yield* Effect.promise(() => rt.dispose());
    return ok;
  },
);

const verifyHeadlessQuadAndPmrem = Effect.fn(function* verifyHeadlessQuadAndPmrem(
  ren: Effect.Success<typeof GpuRenderer>,
  sceneData: ReturnType<typeof buildMutableWave2Scene>,
): Effect.fn.Return<boolean> {
  yield* ren.setRenderTarget(Option.getOrNull(Option.none()));
  const hdrRt = createRenderTarget({
    width: PROBE.eight,
    height: PROBE.eight,
    format: "rgba16float",
  });
  const quadMat = createNodeMaterial({
    id: "hl-tsl-quad",
    toneMapped: false,
    color: { red: PROBE.one, green: PROBE.one, blue: PROBE.zero },
  });
  yield* ren.renderFullscreenQuad(hdrRt, quadMat);
  const f16Bytes = yield* ren.readRenderTargetPixels(hdrRt);
  const pmrem = yield* ren.pmremFromScene(
    { scene: sceneData.scene, camera: sceneData.camera, materials: {} },
    { size: PROBE.eight },
  );
  pmrem.dispose();
  hdrRt.dispose();
  quadMat.dispose();
  return (
    f16Bytes.length === PROBE.eight * PROBE.eight * PROBE.eight &&
    pmrem.texture.mipLevelCount === PROBE.one
  );
});

const runHeadlessBody = Effect.fn(function* runHeadlessBody(): Effect.fn.Return<
  boolean,
  never,
  GpuRenderer
> {
  const ren = yield* GpuRenderer;
  const sceneData = buildMutableWave2Scene();
  const offRt = createRenderTarget({ width: PROBE.eight, height: PROBE.eight });
  yield* ren.setRenderTarget(offRt);
  const stats = yield* ren.renderScene({
    scene: sceneData.scene,
    camera: sceneData.camera,
    materials: {},
  });
  yield* ren.renderFullscreenQuad(offRt, standardMaterial({ id: "hl-quad" }));
  const px = yield* ren.readRenderTargetPixels(offRt);
  const extraOk = yield* verifyHeadlessQuadAndPmrem(ren, sceneData);
  offRt.dispose();
  return (
    stats.drawCalls >= PROBE.four &&
    px.length === PROBE.eight * PROBE.eight * PROBE.four &&
    extraOk &&
    offRt.disposed
  );
});

const runHeadlessRuntimeSuite = Effect.fn(
  function* runHeadlessRuntimeSuite(): Effect.fn.Return<boolean> {
    const rt = ManagedRuntime.make(headlessBackendLive({ width: PROBE.size, height: PROBE.size }));
    const ok = yield* Effect.promise(() => rt.runPromise(runHeadlessBody()));
    yield* Effect.promise(() => rt.dispose());
    return ok;
  },
);

const runScenarioTask = (scenario: RuntimeScenario): Effect.Effect<boolean> => {
  if (scenario === "webgpu") {
    return runWebGpuRuntimeSuite();
  }
  return runHeadlessRuntimeSuite();
};

const checkRuntimeObs = (observations: readonly Observation[], expected: boolean): Verdict => {
  let actual: unknown = false;
  for (const item of observations) {
    if (item.checkpoint === "runtimeOk") {
      actual = item.value;
    }
  }
  if (!Predicate.isBoolean(actual) || actual !== expected) {
    return Option.fromUndefinedOr(differs("runtimeOk", "runtimeOk", actual, expected)).pipe(
      Option.getOrElse(() => pass),
    );
  }
  return pass;
};

oracleProperty({
  id: "effect-three.renderer.wave2-runtime-webgpu-and-headless",
  owns: [
    "src/renderer/targets/targets.ts#createRenderTarget",
    "src/renderer/shadow/shadow-camera.ts#computeLightShadowMatrix",
  ],
  law: {
    statement: AUTHORITY,
    authority: AUTHORITY,
    limits: "Spy WebGPU device and headless software backend Wave 2 scene/shadow/MRT/PMREM tests.",
  },
  histories: SCENARIOS,
  model: () => ({ runtimeOk: true }),
  driver: (scenario, observe) =>
    Effect.runPromise(
      runScenarioTask(scenario).pipe(
        Effect.tap((ok) =>
          Effect.sync(() => {
            observe("runtimeOk", ok);
          }),
        ),
        Effect.asVoid,
      ),
    ),
  check: (_scenario, observations, expected) => checkRuntimeObs(observations, expected.runtimeOk),
});
