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

import type { DeviceLostInfo } from "#/types.ts";

import {
  GpuRenderer,
  computeLightShadowMatrix,
  createRenderTarget,
  headlessBackendLive,
  webGpuBackendLive,
} from "./index.ts";
import type { WebGpuBufferLike, WebGpuDeviceLike, WebGpuTextureLike } from "./scene-types.ts";

/** @hime5 effect-three.test.wave2-runtime.nums */
const NUM = {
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
    inc: (name: string, val = NUM.one): void => {
      map.set(name, (map.get(name) ?? NUM.zero) + val);
    },
    get: (name: string): number => map.get(name) ?? NUM.zero,
    recordMaxInstance: (count: number): void => {
      map.set("maxInst", Math.max(map.get("maxInst") ?? NUM.zero, count));
    },
  };
};

const makeSpyBuffer = (byteLength: number): WebGpuBufferLike => ({
  mapAsync: () => Promise.resolve(),
  getMappedRange: () => new ArrayBuffer(Math.max(NUM.minBuf, byteLength)),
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
      counters.recordMaxInstance(args[NUM.one] ?? NUM.one);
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
  lod.addLevel(mesh, NUM.zero);
  scene.add(lod);
  scene.add(createInstancedMeshHandle(geom, mat, { maxCount: NUM.four }));
  scene.add(
    createMultiDrawMesh(geom, mat, {
      maxDraws: NUM.four,
      ranges: [
        { start: NUM.zero, count: NUM.six, instanceCount: NUM.one, visible: true },
        { start: NUM.six, count: NUM.six, instanceCount: NUM.two, visible: true },
      ],
    }),
  );
  scene.add(createMesh(geom, lineBasicMaterial({ id: "line-m" })));
};

const createWave2Camera = (): ReturnType<typeof createPerspectiveCameraHandle> => {
  const camera = createPerspectiveCameraHandle({
    fov: NUM.fov,
    aspect: NUM.one,
    near: NUM.near,
    far: NUM.far,
  });
  camera.position.set(NUM.zero, NUM.zero, NUM.camZ);
  camera.lookAt({ x: NUM.zero, y: NUM.zero, zz: NUM.zero });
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
    boxGeometry({ width: NUM.one, height: NUM.one, depth: NUM.one }),
  );
  const extraAttr = createBufferAttribute(new Float32Array(NUM.sixteen * NUM.three), NUM.three);
  geom.setAttribute("aExtra", extraAttr);
  let beforeCalls: number = NUM.zero;
  addMutableMeshes(scene, geom, () => {
    beforeCalls += NUM.one;
  });
  const shadowCaster = createDirectionalShadowCaster({
    id: "sun",
    autoUpdate: false,
    mapSize: { width: NUM.shadowSize, height: NUM.shadowSize },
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
    width: NUM.size,
    height: NUM.size,
    attachments: [
      { name: "output", format: "rgba8unorm", blendMode: "material" },
      { name: "normal", format: "rgba8unorm", blendMode: "none" },
    ],
  });
  rt.setSize(NUM.shadowSize, NUM.shadowSize);
  return rt;
};

const verifyPmremAndReset = (
  ren: Effect.Success<typeof GpuRenderer>,
  rt: ReturnType<typeof createRenderTarget>,
  input: Parameters<Effect.Success<typeof GpuRenderer>["renderScene"]>[0],
): Effect.Effect<boolean> =>
  Effect.gen(function* checkPmrem() {
    const rtPixels = yield* ren.readRenderTargetPixels(rt);
    yield* ren.renderFullscreenQuad(rt, standardMaterial({ id: "quad-mat" }));
    const pmrem = yield* ren.pmremFromScene(input, { size: NUM.eight, sigma: NUM.dt });
    yield* ren.setViewport(Option.getOrNull(Option.none()));
    yield* ren.setRenderTarget(Option.getOrNull(Option.none()));
    const clearedRt = yield* ren.getRenderTarget;
    rt.dispose();
    return (
      rtPixels.length === NUM.shadowSize * NUM.shadowSize * NUM.four &&
      pmrem.texture.faces.length === NUM.six &&
      pmrem.texture.mipLevelCount > NUM.one &&
      Option.isNone(clearedRt) &&
      rt.disposed
    );
  });

const renderShadowAndUpdateAttr = (
  ren: Effect.Success<typeof GpuRenderer>,
  sceneData: ReturnType<typeof buildMutableWave2Scene>,
  input: Parameters<Effect.Success<typeof GpuRenderer>["renderScene"]>[0],
): Effect.Effect<number> =>
  Effect.gen(function* twoFrames() {
    const stats1 = yield* ren.renderScene(input);
    sceneData.extraAttr.addUpdateRange(NUM.zero, NUM.six);
    sceneData.extraAttr.needsUpdate = true;
    yield* ren.renderScene(input);
    return stats1.drawCalls;
  });

const verifyTargetsShadowsAndPmrem = (
  ren: Effect.Success<typeof GpuRenderer>,
  counters: SpyGpuCounters,
  sceneData: ReturnType<typeof buildMutableWave2Scene>,
): Effect.Effect<boolean> =>
  Effect.gen(function* checkTargets() {
    const rt = buildMrtRenderTarget();
    yield* ren.setShadowMapEnabled(true, "pcf-soft");
    yield* ren.setRenderTarget(rt);
    yield* ren.setViewport({ x: NUM.zero, y: NUM.zero, width: NUM.size, height: NUM.size });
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
      drawCalls >= NUM.four &&
      !sceneData.shadowCaster.needsUpdate &&
      counters.get("maxInst") >= NUM.four &&
      counters.get("viewport") >= NUM.one &&
      counters.get("scissor") >= NUM.one &&
      counters.get("writeBuffer") > writesBefore &&
      Number.isFinite(mat[NUM.zero]) &&
      pmremOk &&
      sceneData.getBeforeCalls() >= NUM.two
    );
  });

const runGpuProgramBody = (
  counters: SpyGpuCounters,
  lostPromise: Promise<DeviceLostInfo>,
): Effect.Effect<boolean, never, GpuRenderer> =>
  Effect.gen(function* body() {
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

const runWebGpuRuntimeSuite = (): Effect.Effect<boolean> =>
  Effect.gen(function* runGpuSuite() {
    const lostPromise = Promise.resolve<DeviceLostInfo>({ reason: "destroyed", message: "test" });
    const { device, counters } = createSpyWebGpuDevice(lostPromise);
    const rt = ManagedRuntime.make(
      webGpuBackendLive({ width: NUM.size, height: NUM.size, gpuDevice: device }),
    );
    const ok = yield* Effect.promise(() => rt.runPromise(runGpuProgramBody(counters, lostPromise)));
    yield* Effect.promise(() => rt.dispose());
    return ok;
  });

const verifyHeadlessQuadAndPmrem = (
  ren: Effect.Success<typeof GpuRenderer>,
  sceneData: ReturnType<typeof buildMutableWave2Scene>,
): Effect.Effect<boolean> =>
  Effect.gen(function* checkExtra() {
    yield* ren.setRenderTarget(Option.getOrNull(Option.none()));
    const hdrRt = createRenderTarget({
      width: NUM.eight,
      height: NUM.eight,
      format: "rgba16float",
    });
    const quadMat = createNodeMaterial({
      id: "hl-tsl-quad",
      toneMapped: false,
      color: { red: NUM.one, green: NUM.one, blue: NUM.zero },
    });
    yield* ren.renderFullscreenQuad(hdrRt, quadMat);
    const f16Bytes = yield* ren.readRenderTargetPixels(hdrRt);
    const pmrem = yield* ren.pmremFromScene(
      { scene: sceneData.scene, camera: sceneData.camera, materials: {} },
      { size: NUM.eight },
    );
    pmrem.dispose();
    hdrRt.dispose();
    quadMat.dispose();
    return (
      f16Bytes.length === NUM.eight * NUM.eight * NUM.eight && pmrem.texture.mipLevelCount > NUM.one
    );
  });

const runHeadlessBody = (): Effect.Effect<boolean, never, GpuRenderer> =>
  Effect.gen(function* body() {
    const ren = yield* GpuRenderer;
    const sceneData = buildMutableWave2Scene();
    const offRt = createRenderTarget({ width: NUM.eight, height: NUM.eight });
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
      stats.drawCalls >= NUM.four &&
      px.length === NUM.eight * NUM.eight * NUM.four &&
      extraOk &&
      offRt.disposed
    );
  });

const runHeadlessRuntimeSuite = (): Effect.Effect<boolean> =>
  Effect.gen(function* runHeadless() {
    const rt = ManagedRuntime.make(headlessBackendLive({ width: NUM.size, height: NUM.size }));
    const ok = yield* Effect.promise(() => rt.runPromise(runHeadlessBody()));
    yield* Effect.promise(() => rt.dispose());
    return ok;
  });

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
    "src/renderer/targets.ts#createRenderTarget",
    "src/renderer/shadow-pass.ts#computeLightShadowMatrix",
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
