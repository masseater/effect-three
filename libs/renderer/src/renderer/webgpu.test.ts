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
import type { WebGpuDeviceLike } from "./scene-types.ts";

/** @hime5 effect-three.test.webgpu.nums */
const NUM = {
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
        geometry: boxGeometry({ width: NUM.one, height: NUM.one, depth: NUM.one }),
        materialId: "mat-a",
        position: { x: NUM.zero, y: NUM.zero, zz: NUM.zero },
      }),
      meshNode({
        id: "box-b",
        geometry: boxGeometry({ width: NUM.two, height: NUM.one, depth: NUM.one }),
        materialId: "mat-a",
        position: { x: NUM.zero, y: NUM.zero, zz: -NUM.two },
      }),
    ],
  }),
  camera: cameraLookAt(
    perspectiveCamera({
      fovDegrees: NUM.fov,
      aspect: NUM.one,
      near: NUM.near,
      far: NUM.far,
      position: { x: NUM.zero, y: NUM.zero, zz: NUM.three },
      depthMode: "webgl-neg-one-to-one",
    }),
    { x: NUM.zero, y: NUM.zero, zz: NUM.zero },
  ),
  materials: { "mat-a": standardMaterial({ id: "mat-a" }) },
  lights: [
    directionalLight({
      position: { x: NUM.two, y: NUM.three, zz: NUM.four },
      intensity: NUM.lightInt,
    }),
  ],
});

const countTrue = (flags: readonly boolean[]): number => {
  let count = NUM.zero;
  for (const flag of flags) {
    if (flag) {
      count += NUM.one;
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
  #renderPipelines = NUM.zero;
  #computePipelines = NUM.zero;
  #computeDispatches = NUM.zero;
  #copyCalls = NUM.zero;
  #submits = NUM.zero;
  #writes = NUM.zero;
  #computeBindEntries = NUM.zero;
  #destroyed = false;

  public readonly queue: WebGpuDeviceLike["queue"] = {
    writeBuffer: (): void => {
      this.#writes += NUM.one;
    },
    writeTexture: (): void => {
      this.#writes += NUM.one;
    },
    submit: (): void => {
      this.#submits += NUM.one;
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
    this.#renderPipelines += NUM.one;
    return { getBindGroupLayout: (): object => ({}) };
  }

  public createComputePipeline(): ReturnType<WebGpuDeviceLike["createComputePipeline"]> {
    this.#computePipelines += NUM.one;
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
          this.#computeDispatches += NUM.one;
        },
        end: EffFunction.constVoid,
      }),
      copyTextureToBuffer: (): void => {
        this.#copyCalls += NUM.one;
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
  snap.shaderModuleCount >= NUM.four &&
  snap.renderPipelines >= NUM.one &&
  snap.computePipelines === NUM.one &&
  snap.hasDrawIndexed &&
  snap.computeDispatches === NUM.one &&
  snap.computeBindEntries === NUM.one &&
  snap.copyToBufferCalls === NUM.one &&
  snap.queueSubmits >= NUM.four &&
  snap.allBuffersDestroyed &&
  snap.allTexturesDestroyed &&
  !snap.deviceDestroyed;

const runComputeAndReadback = (
  ren: GpuRenderer["Service"],
  externalBuf: ReturnType<WebGpuDeviceLike["createBuffer"]>,
): Effect.Effect<Readonly<{ pixelLen: number; compiledLen: number }>> =>
  Effect.gen(function* execOps() {
    yield* ren.dispatchCompute({
      wgsl: "@compute @workgroup_size(1) fn main() {}",
      workgroups: [NUM.four, NUM.two, NUM.one],
      bindings: [{ binding: NUM.zero, buffer: externalBuf, size: NUM.canvasBytes }],
    });
    const pixels = yield* ren.readPixels({
      x: NUM.zero,
      y: NUM.zero,
      width: NUM.four,
      height: NUM.four,
    });
    const fib = yield* ren.compileAsync(
      "@vertex fn main() -> @builtin(position) vec4<f32> { return vec4<f32>(0.0); }",
    );
    const compiledLen = yield* Fiber.join(fib);
    return { pixelLen: pixels.length, compiledLen };
  });

const runGpuSession = (
  snapFn: () => MockGpuSnapshot,
  resizeFn: (size: number) => void,
  externalBuf: ReturnType<WebGpuDeviceLike["createBuffer"]>,
): Effect.Effect<boolean, never, GpuRenderer> =>
  Effect.gen(function* execGpu() {
    const ren = yield* GpuRenderer;
    const sceneSpec = buildGpuScene();
    const stats1 = yield* ren.renderScene(sceneSpec);
    const bufs1 = snapFn().bufferCount;
    yield* ren.renderScene(sceneSpec);
    const pooledOk = bufs1 === snapFn().bufferCount;
    resizeFn(NUM.thirtyTwo);
    yield* ren.renderScene(sceneSpec);
    const ops = yield* runComputeAndReadback(ren, externalBuf);
    return (
      stats1.backend === "webgpu" &&
      pooledOk &&
      snapFn().destroyedTextureCount >= NUM.two &&
      ops.pixelLen === NUM.canvasBytes &&
      ops.compiledLen > NUM.zero
    );
  });

const verifyGpuPoolingAndResize = (mode: ToneMappingKind): Effect.Effect<boolean> =>
  Effect.gen(function* runGpu() {
    const device = new RecordingGpuDevice();
    let curSize: number = NUM.sixteen;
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
        width: NUM.sixteen,
        height: NUM.sixteen,
        canvas: surface,
        gpuDevice: device,
        toneMapping: mode,
      }),
    );
    const externalBuf = device.createBuffer({ size: NUM.canvasBytes, usage: NUM.bufUsage });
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
  usage: NUM.bufUsage,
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
  let bindGroupEntryCount = NUM.zero;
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
        webGpuBackendLive({ width: NUM.sixteen, height: NUM.sixteen }),
      );
      const extBuf = makeNativeBufStub(NUM.canvasBytes);
      yield* Effect.promise(() =>
        rt.runPromise(
          Effect.gen(function* runNativeCompute() {
            const ren = yield* GpuRenderer;
            yield* ren.dispatchCompute({
              wgsl: "@compute @workgroup_size(1) fn main() {}",
              workgroups: [NUM.one, NUM.one, NUM.one],
              bindings: [{ binding: NUM.zero, buffer: extBuf, size: NUM.canvasBytes }],
            });
          }),
        ),
      );
      const before = stub.getState().destroyed;
      yield* Effect.promise(() => rt.dispose());
      const after = stub.getState();
      return !before && after.destroyed && after.bindGroupEntryCount === NUM.one;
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
  owns: ["src/renderer/webgpu-backend.ts#createWebGpuRendererService"],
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
