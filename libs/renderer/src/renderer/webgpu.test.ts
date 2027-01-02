import { directionalLight } from "@effect-three/shading/lights";
import { standardMaterial } from "@effect-three/shading/materials";
import { cameraLookAt, perspectiveCamera } from "@effect-three/spatial/cameras";
import { boxGeometry } from "@effect-three/spatial/geometry";
import { meshNode, sceneNode } from "@effect-three/spatial/scene";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Effect, Fiber, Function as EffFunction, ManagedRuntime, Option, Predicate } from "effect";
import type { Scope } from "effect";

import type { ToneMappingKind } from "#/types.ts";

import { GpuRenderer, webGpuBackendLive } from "./index.ts";
import type { WebGpuDeviceLike } from "./scene-input/index.ts";

/** @hime5 effect-three.test.webgpu.nums */
const PROBE = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  sixteen: 16,
  thirtyTwo: 32,
  fov: 50,
  canvasBytes: 64,
  near: 0.1,
  far: 20,
  lightInt: 2,
  bufUsage: 128,
} as const;

/** @hime5 effect-three.test.webgpu.authority */
const AUTHORITY =
  "WebGPU pools per-frame uniform buffers, destroys replaced targets on resize, preserves tracked and native GPUBuffer compute bindings, destroys owned navigator.gpu devices on Scope exit, and WebGL2 fails cleanly on invalid canvas.";

/** @hime5 effect-three.test.webgpu.modes */
const MODES: readonly ToneMappingKind[] = ["aces-filmic", "agx"];

/** @hime5 effect-three.test.webgpu.snapshot */
interface MockGpuSnapshot {
  readonly shaderModuleCount: number;
  readonly renderPipelines: number;
  readonly computePipelines: number;
  readonly hasDrawIndexed: boolean;
  readonly computeDispatches: number;
  readonly copyToBufferCalls: number;
  readonly queueSubmits: number;
  readonly bufferCount: number;
  readonly destroyedTextureCount: number;
  readonly computeBindEntries: number;
  readonly allBuffersDestroyed: boolean;
  readonly allTexturesDestroyed: boolean;
  readonly deviceDestroyed: boolean;
}

const buildGpuScene = (): Readonly<{
  scene: ReturnType<typeof sceneNode>;
  camera: ReturnType<typeof perspectiveCamera>;
  materials: Readonly<Record<string, ReturnType<typeof standardMaterial>>>;
  lights: readonly ReturnType<typeof directionalLight>[];
}> => ({
  scene: sceneNode({
    id: "gpu-root",
    children: [
      meshNode({
        id: "box-a",
        geometry: boxGeometry({ width: PROBE.one, height: PROBE.one, depth: PROBE.one }),
        materialId: "mat-a",
        position: { x: PROBE.zero, y: PROBE.zero, zz: PROBE.zero },
      }),
      meshNode({
        id: "box-b",
        geometry: boxGeometry({ width: PROBE.two, height: PROBE.one, depth: PROBE.one }),
        materialId: "mat-a",
        position: { x: PROBE.zero, y: PROBE.zero, zz: -PROBE.two },
      }),
    ],
  }),
  camera: cameraLookAt(
    perspectiveCamera({
      fovDegrees: PROBE.fov,
      aspect: PROBE.one,
      near: PROBE.near,
      far: PROBE.far,
      position: { x: PROBE.zero, y: PROBE.zero, zz: PROBE.three },
      depthMode: "webgl-neg-one-to-one",
    }),
    { x: PROBE.zero, y: PROBE.zero, zz: PROBE.zero },
  ),
  materials: { "mat-a": standardMaterial({ id: "mat-a" }) },
  lights: [
    directionalLight({
      position: { x: PROBE.two, y: PROBE.three, zz: PROBE.four },
      intensity: PROBE.lightInt,
    }),
  ],
});

const countTrue = (flags: readonly boolean[]): number => {
  let count = PROBE.zero;
  for (const flag of flags) {
    if (flag) {
      count += PROBE.one;
    }
  }
  return count;
};

type RecEncoder = ReturnType<WebGpuDeviceLike["createCommandEncoder"]>;

class RecordingGpuDevice implements WebGpuDeviceLike {
  readonly #shaderModules: string[] = [];
  readonly #bufferDestroyed: boolean[] = [];
  readonly #textureDestroyed: boolean[] = [];
  #hasDrawIndexed = false;
  #renderPipelines = PROBE.zero;
  #computePipelines = PROBE.zero;
  #computeDispatches = PROBE.zero;
  #copyCalls = PROBE.zero;
  #submits = PROBE.zero;
  #writes = PROBE.zero;
  #computeBindEntries = PROBE.zero;
  #destroyed = false;

  public readonly queue: WebGpuDeviceLike["queue"] = {
    writeBuffer: (): void => {
      this.#writes += PROBE.one;
    },
    writeTexture: (): void => {
      this.#writes += PROBE.one;
    },
    submit: (): void => {
      this.#submits += PROBE.one;
    },
  };

  public createShaderModule(desc: GPUShaderModuleDescriptor): object {
    this.#shaderModules.push(desc.code);
    return desc;
  }

  public createBuffer(desc: GPUBufferDescriptor): ReturnType<WebGpuDeviceLike["createBuffer"]> {
    const slot = this.#bufferDestroyed.length;
    this.#bufferDestroyed.push(false);
    const backing = new ArrayBuffer(desc.size);
    return {
      mapAsync: (): Promise<void> => Promise.resolve(),
      getMappedRange: (): ArrayBuffer => backing,
      unmap: EffFunction.constVoid,
      destroy: (): void => {
        this.#bufferDestroyed[slot] = true;
      },
    };
  }

  public createTexture(): ReturnType<WebGpuDeviceLike["createTexture"]> {
    const slot = this.#textureDestroyed.length;
    this.#textureDestroyed.push(false);
    return {
      createView: (): object => ({}),
      destroy: (): void => {
        this.#textureDestroyed[slot] = true;
      },
    };
  }

  public createSampler(): object {
    return { writes: this.#writes };
  }

  public createRenderPipeline(): ReturnType<WebGpuDeviceLike["createRenderPipeline"]> {
    this.#renderPipelines += PROBE.one;
    return { getBindGroupLayout: (): object => ({}) };
  }

  public createComputePipeline(): ReturnType<WebGpuDeviceLike["createComputePipeline"]> {
    this.#computePipelines += PROBE.one;
    return { getBindGroupLayout: (): object => ({ isCompute: true }) };
  }

  public createBindGroup(desc: Readonly<{ layout: object; entries: readonly unknown[] }>): object {
    if ("isCompute" in desc.layout) {
      this.#computeBindEntries += desc.entries.length;
    }
    return { count: desc.entries.length };
  }

  public createCommandEncoder(): RecEncoder {
    return {
      beginRenderPass: (): ReturnType<RecEncoder["beginRenderPass"]> => ({
        setPipeline: EffFunction.constVoid,
        setBindGroup: EffFunction.constVoid,
        setVertexBuffer: EffFunction.constVoid,
        setIndexBuffer: EffFunction.constVoid,
        drawIndexed: (): void => {
          this.#hasDrawIndexed = true;
        },
        end: EffFunction.constVoid,
      }),
      beginComputePass: (): ReturnType<RecEncoder["beginComputePass"]> => ({
        setPipeline: EffFunction.constVoid,
        setBindGroup: EffFunction.constVoid,
        dispatchWorkgroups: (): void => {
          this.#computeDispatches += PROBE.one;
        },
        end: EffFunction.constVoid,
      }),
      copyTextureToBuffer: (): void => {
        this.#copyCalls += PROBE.one;
      },
      finish: (): object => ({ writes: this.#writes }),
    };
  }

  public destroy(): void {
    this.#destroyed = true;
  }

  public snapshot(): MockGpuSnapshot {
    const destroyedTex = countTrue(this.#textureDestroyed);
    return {
      shaderModuleCount: this.#shaderModules.length,
      renderPipelines: this.#renderPipelines,
      computePipelines: this.#computePipelines,
      hasDrawIndexed: this.#hasDrawIndexed,
      computeDispatches: this.#computeDispatches,
      copyToBufferCalls: this.#copyCalls,
      queueSubmits: this.#submits,
      bufferCount: this.#bufferDestroyed.length,
      destroyedTextureCount: destroyedTex,
      computeBindEntries: this.#computeBindEntries,
      allBuffersDestroyed: countTrue(this.#bufferDestroyed) === this.#bufferDestroyed.length,
      allTexturesDestroyed: destroyedTex === this.#textureDestroyed.length,
      deviceDestroyed: this.#destroyed,
    };
  }
}

const checkGpuSnapshot = (snap: MockGpuSnapshot): boolean =>
  snap.shaderModuleCount >= PROBE.four &&
  snap.renderPipelines >= PROBE.one &&
  snap.computePipelines === PROBE.one &&
  snap.hasDrawIndexed &&
  snap.computeDispatches === PROBE.one &&
  snap.computeBindEntries === PROBE.one &&
  snap.copyToBufferCalls === PROBE.one &&
  snap.queueSubmits >= PROBE.four &&
  snap.allBuffersDestroyed &&
  snap.allTexturesDestroyed &&
  !snap.deviceDestroyed;

const runComputeAndReadback = Effect.fn(function* runComputeAndReadback(
  ren: GpuRenderer["Service"],
  externalBuf: ReturnType<WebGpuDeviceLike["createBuffer"]>,
): Effect.fn.Return<Readonly<{ pixelLen: number; compiledLen: number }>> {
  yield* ren.dispatchCompute({
    wgsl: "@compute @workgroup_size(1) fn main() {}",
    workgroups: [PROBE.four, PROBE.two, PROBE.one],
    bindings: [{ binding: PROBE.zero, buffer: externalBuf, size: PROBE.canvasBytes }],
  });
  const pixels = yield* ren.readPixels({
    x: PROBE.zero,
    y: PROBE.zero,
    width: PROBE.four,
    height: PROBE.four,
  });
  const fib = yield* ren.compileAsync(
    "@vertex fn main() -> @builtin(position) vec4<f32> { return vec4<f32>(0.0); }",
  );
  const compiledLen = yield* Fiber.join(fib);
  return { pixelLen: pixels.length, compiledLen };
});

const runGpuSession = Effect.fn(function* runGpuSession(
  snapFn: () => MockGpuSnapshot,
  resizeFn: (size: number) => void,
  externalBuf: ReturnType<WebGpuDeviceLike["createBuffer"]>,
): Effect.fn.Return<boolean, never, GpuRenderer> {
  const ren = yield* GpuRenderer;
  const sceneSpec = buildGpuScene();
  const stats1 = yield* ren.renderScene(sceneSpec);
  const bufs1 = snapFn().bufferCount;
  yield* ren.renderScene(sceneSpec);
  const pooledOk = bufs1 === snapFn().bufferCount;
  resizeFn(PROBE.thirtyTwo);
  yield* ren.renderScene(sceneSpec);
  const ops = yield* runComputeAndReadback(ren, externalBuf);
  return (
    stats1.backend === "webgpu" &&
    pooledOk &&
    snapFn().destroyedTextureCount >= PROBE.two &&
    ops.pixelLen === PROBE.canvasBytes &&
    ops.compiledLen > PROBE.zero
  );
});

const verifyGpuPoolingAndResize = Effect.fn(function* verifyGpuPoolingAndResize(
  mode: ToneMappingKind,
): Effect.fn.Return<boolean> {
  const device = new RecordingGpuDevice();
  let curSize: number = PROBE.sixteen;
  const surface = {
    get width(): number {
      return curSize;
    },
    get height(): number {
      return curSize;
    },
    getContext: (): null => Option.getOrNull(Option.none()),
  };
  const gpuRt = ManagedRuntime.make(
    webGpuBackendLive({
      width: PROBE.sixteen,
      height: PROBE.sixteen,
      canvas: surface,
      gpuDevice: device,
      toneMapping: mode,
    }),
  );
  const externalBuf = device.createBuffer({ size: PROBE.canvasBytes, usage: PROBE.bufUsage });
  const sessionOk = yield* Effect.promise(() =>
    gpuRt.runPromise(
      runGpuSession(
        () => device.snapshot(),
        (next) => {
          curSize = next;
        },
        externalBuf,
      ),
    ),
  );
  externalBuf.destroy();
  yield* Effect.promise(() => gpuRt.dispose());
  return sessionOk && checkGpuSnapshot(device.snapshot());
});

const makeNativeBufStub = (
  size: number,
): Readonly<{
  size: number;
  usage: number;
  mapState: string;
  mapAsync: () => Promise<void>;
  getMappedRange: () => ArrayBuffer;
  unmap: () => void;
  destroy: () => void;
}> => ({
  size,
  usage: PROBE.bufUsage,
  mapState: "unmapped",
  mapAsync: (): Promise<void> => Promise.resolve(),
  getMappedRange: (): ArrayBuffer => new ArrayBuffer(size),
  unmap: EffFunction.constVoid,
  destroy: EffFunction.constVoid,
});

const makeNativeGpuStub = (): Readonly<{
  device: object;
  getState: () => Readonly<{ destroyed: boolean; bindGroupEntryCount: number }>;
}> => {
  let destroyed = false;
  let bindGroupEntryCount = PROBE.zero;
  const device = {
    features: new Set<string>(),
    limits: {},
    queue: {
      writeBuffer: EffFunction.constVoid,
      writeTexture: EffFunction.constVoid,
      submit: EffFunction.constVoid,
    },
    createShaderModule: (desc: object): object => desc,
    createBuffer: (desc: Readonly<{ size: number }>): object => makeNativeBufStub(desc.size),
    createTexture: (): object => ({
      createView: (): object => ({}),
      destroy: EffFunction.constVoid,
    }),
    createSampler: (): object => ({}),
    createRenderPipeline: (): object => ({ getBindGroupLayout: (): object => ({}) }),
    createComputePipeline: (): object => ({ getBindGroupLayout: (): object => ({}) }),
    createBindGroup: (desc: Readonly<{ entries: readonly unknown[] }>): object => {
      bindGroupEntryCount += desc.entries.length;
      return {};
    },
    createCommandEncoder: (): object => ({
      beginComputePass: (): object => ({
        setPipeline: EffFunction.constVoid,
        setBindGroup: EffFunction.constVoid,
        dispatchWorkgroups: EffFunction.constVoid,
        end: EffFunction.constVoid,
      }),
      finish: (): object => ({}),
    }),
    destroy: (): void => {
      destroyed = true;
    },
  };
  return { device, getState: () => ({ destroyed, bindGroupEntryCount }) };
};

const withStubbedNavigatorGpu = (device: object): Effect.Effect<void, never, Scope.Scope> => {
  const prevDesc = Object.getOwnPropertyDescriptor(navigator, "gpu");
  return Effect.acquireRelease(
    Effect.sync(() => {
      Object.defineProperty(navigator, "gpu", {
        configurable: true,
        value: {
          requestAdapter: (): Promise<object> =>
            Promise.resolve({ requestDevice: (): Promise<object> => Promise.resolve(device) }),
          getPreferredCanvasFormat: (): GPUTextureFormat => "rgba8unorm",
        },
      });
    }),
    () =>
      Effect.sync(() => {
        if (Predicate.isNotUndefined(prevDesc)) {
          Object.defineProperty(navigator, "gpu", prevDesc);
        } else {
          Reflect.deleteProperty(navigator, "gpu");
        }
      }),
  );
};

const verifyNavigatorGpu = (): Effect.Effect<boolean> =>
  Effect.scoped(
    Effect.gen(function* runAutoGpu() {
      const stub = makeNativeGpuStub();
      yield* withStubbedNavigatorGpu(stub.device);
      const rt = ManagedRuntime.make(
        webGpuBackendLive({ width: PROBE.sixteen, height: PROBE.sixteen }),
      );
      const extBuf = makeNativeBufStub(PROBE.canvasBytes);
      yield* Effect.promise(() =>
        rt.runPromise(
          Effect.gen(function* runNativeCompute() {
            const ren = yield* GpuRenderer;
            yield* ren.dispatchCompute({
              wgsl: "@compute @workgroup_size(1) fn main() {}",
              workgroups: [PROBE.one, PROBE.one, PROBE.one],
              bindings: [{ binding: PROBE.zero, buffer: extBuf, size: PROBE.canvasBytes }],
            });
          }),
        ),
      );
      const before = stub.getState().destroyed;
      yield* Effect.promise(() => rt.dispose());
      const after = stub.getState();
      return !before && after.destroyed && after.bindGroupEntryCount === PROBE.one;
    }),
  );

const checkGpuObs = (observations: readonly Observation[], expected: boolean): Verdict => {
  let actual: unknown = false;
  for (const item of observations) {
    if (item.checkpoint === "gpuOk") {
      actual = item.value;
    }
  }
  if (!Predicate.isBoolean(actual) || actual !== expected) {
    return Option.fromUndefinedOr(differs("gpuOk", "gpuOk", actual, expected)).pipe(
      Option.getOrElse(() => pass),
    );
  }
  return pass;
};

oracleProperty({
  id: "effect-three.renderer.webgpu-pooling-resize-compute-and-dispose",
  owns: ["src/renderer/webgpu/webgpu-backend.ts#createWebGpuRendererService"],
  law: {
    statement:
      "WebGPU pools per-frame uniform buffers, destroys replaced render targets on resize, preserves tracked and native GPUBuffer compute bindings, and destroys owned navigator.gpu devices on Scope exit.",
    authority: AUTHORITY,
    limits: "16x16->32x32 WebGPU recording double and native navigator.gpu stub.",
  },
  histories: MODES,
  model: () => ({ gpuOk: true }),
  driver: (mode, observe) =>
    Effect.runPromise(
      Effect.all([verifyGpuPoolingAndResize(mode), verifyNavigatorGpu()], {
        concurrency: 1,
      }).pipe(
        Effect.tap(([poolOk, navOk]) =>
          Effect.sync(() => {
            observe("gpuOk", poolOk && navOk);
          }),
        ),
        Effect.asVoid,
      ),
    ),
  check: (_mode, observations, expected) => checkGpuObs(observations, expected.gpuOk),
});
