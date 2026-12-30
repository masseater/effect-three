import { createDirectionalShadowCaster } from "@effect-three/shading/lights";
import { createMeshStandardNodeMaterial } from "@effect-three/shading/materials";
import { createDataTextureHandle, createDepthTexture } from "@effect-three/shading/textures";
import { meshNode, sceneNode } from "@effect-three/spatial/scene";
import { tslFn, tslOnObjectUpdate, tslPositionLocal } from "@effect-three/tsl/tsl";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Function as EffFunction, Option, Predicate } from "effect";

import { createRendererRuntimeState } from "./backend-shared.ts";
import { createRenderTarget } from "./targets.ts";
import {
  beginGpuSceneSession,
  buildScenePipelineReq,
  createWebGpuTracker,
  runGpuShadowPasses,
} from "./webgpu-pass.ts";
import type { GpuPassHelperHost } from "./webgpu-pass.ts";

type SpyDevice = Parameters<typeof createWebGpuTracker>[0];
type SpyTexture = ReturnType<ReturnType<typeof createWebGpuTracker>["getWhiteTexture"]>;
type SceneCamera = Parameters<typeof runGpuShadowPasses>[2]["camera"];
type DrawItemArg = Parameters<typeof buildScenePipelineReq>[1]["item"];

/** @hime5 effect-three.test.webgpu-shadow-pass.nums */
const NUM = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  sixteen: 16,
  biasCustom: 0.0006,
} as const;

/** @hime5 effect-three.test.webgpu-shadow-pass.authority */
const AUTHORITY =
  "WebGPU tracker resolves RT-attached DepthTextureHandle without blank allocation, tracks viewport textures, invokes shadow pass onObjectUpdates, and forwards multi-caster bias & customShadowNode.";

/** @hime5 effect-three.test.webgpu-shadow-pass.ident-mat */
const IDENT_MAT: DrawItemArg["modelMatrix"] = [
  NUM.one,
  NUM.zero,
  NUM.zero,
  NUM.zero,
  NUM.zero,
  NUM.one,
  NUM.zero,
  NUM.zero,
  NUM.zero,
  NUM.zero,
  NUM.one,
  NUM.zero,
  NUM.zero,
  NUM.zero,
  NUM.zero,
  NUM.one,
];

const makeSpyTexture = (onDestroy: () => void): SpyTexture => ({
  createView: () => ({}),
  destroy: onDestroy,
});

const makeSpyEncoder = (): ReturnType<SpyDevice["createCommandEncoder"]> => ({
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

const makeSpyDevice = (bumpTex: () => void): SpyDevice => ({
  createShaderModule: () => ({}),
  createRenderPipeline: () => ({ getBindGroupLayout: () => ({}) }),
  createComputePipeline: () => ({ getBindGroupLayout: () => ({}) }),
  createBuffer: () => ({
    mapAsync: () => Promise.resolve(),
    getMappedRange: () => new ArrayBuffer(NUM.sixteen),
    unmap: EffFunction.constVoid,
    destroy: EffFunction.constVoid,
  }),
  createTexture: (): SpyTexture => {
    bumpTex();
    return makeSpyTexture(EffFunction.constVoid);
  },
  createSampler: () => ({}),
  createBindGroup: () => ({}),
  createCommandEncoder: makeSpyEncoder,
  destroy: EffFunction.constVoid,
  queue: {
    writeBuffer: EffFunction.constVoid,
    writeTexture: EffFunction.constVoid,
    submit: EffFunction.constVoid,
  },
});

const makeTestState = (): ReturnType<typeof createRendererRuntimeState> =>
  createRendererRuntimeState({
    backend: "webgpu",
    width: NUM.sixteen,
    height: NUM.sixteen,
    pixelRatio: NUM.one,
    toneMapping: "none",
    toneMappingExposure: NUM.one,
  });

const makePassHost = (
  device: SpyDevice,
  tracker: ReturnType<typeof createWebGpuTracker>,
  state: ReturnType<typeof createRendererRuntimeState>,
): GpuPassHelperHost => ({
  device,
  tracker,
  state,
  format: "rgba8unorm",
  activeColorTexture: () => tracker.getWhiteTexture(),
  currentSize: () => ({ width: NUM.sixteen, height: NUM.sixteen }),
});

const makeTriangleGeometry = (): Parameters<typeof meshNode>[0]["geometry"] => ({
  attributes: {
    position: {
      array: new Float32Array([
        NUM.zero,
        NUM.zero,
        NUM.zero,
        NUM.one,
        NUM.zero,
        NUM.zero,
        NUM.zero,
        NUM.one,
        NUM.zero,
      ]),
      itemSize: NUM.three,
      normalized: false,
      count: NUM.three,
      usage: "static-draw",
      stepMode: "vertex",
    },
  },
  index: Option.some({
    array: new Uint32Array([NUM.zero, NUM.one, NUM.two]),
    itemSize: NUM.one,
    normalized: false,
    count: NUM.three,
    usage: "static-draw",
    stepMode: "vertex",
  }),
  groups: [],
  drawRange: { start: NUM.zero, count: NUM.three },
  instanceCount: NUM.one,
  boundingBox: Option.none(),
  boundingSphere: Option.none(),
});

const makeIdentityCam = (): SceneCamera => ({
  kind: "orthographic",
  depthMode: "webgpu-zero-to-one",
  position: { x: NUM.zero, y: NUM.zero, zz: NUM.one },
  quaternion: { x: NUM.zero, y: NUM.zero, zz: NUM.zero, ww: NUM.one },
  worldMatrix: IDENT_MAT,
  viewMatrix: IDENT_MAT,
  projectionMatrix: IDENT_MAT,
  near: NUM.zero,
  far: NUM.sixteen,
});

const verifyDistinctDefaultHandles = (tracker: ReturnType<typeof createWebGpuTracker>): boolean => {
  const first = createDataTextureHandle({ width: NUM.four, height: NUM.four });
  const second = createDataTextureHandle({ width: NUM.four, height: NUM.four });
  return tracker.getTexture(first) !== tracker.getTexture(second);
};

const verifyViewportDepthMatch = (
  tracker: ReturnType<typeof createWebGpuTracker>,
  liveDepth: Option.Option<SpyTexture>,
): boolean => {
  const stored = tracker.getViewportTexture("depth");
  return Option.isSome(stored) && Option.isSome(liveDepth) && stored.value !== liveDepth.value;
};

const buildDepthOnlyRt = (): Readonly<{
  depthHandle: ReturnType<typeof createDepthTexture>;
  rt: ReturnType<typeof createRenderTarget>;
}> => {
  const depthHandle = createDepthTexture({
    id: "attached-shadow-depth",
    width: NUM.sixteen,
    height: NUM.sixteen,
    format: "depth16unorm",
    compareFunction: "less-equal",
  });
  const rt = createRenderTarget({
    id: "depth-only-rt",
    width: NUM.sixteen,
    height: NUM.sixteen,
    colorCount: NUM.zero,
    hasDepth: true,
    depthTexture: depthHandle,
  });
  return { depthHandle, rt };
};

const checkDepthHandleBinding = (
  tracker: ReturnType<typeof createWebGpuTracker>,
  spec: Readonly<{
    getTexCount: () => number;
    rt: ReturnType<typeof createRenderTarget>;
    depthHandle: ReturnType<typeof createDepthTexture>;
  }>,
): Readonly<{ rtGpu: ReturnType<typeof tracker.ensureRenderTarget>; ok: boolean }> => {
  const rtGpu = tracker.ensureRenderTarget(spec.rt);
  const countBefore = spec.getTexCount();
  const resolved = tracker.getTexture(spec.depthHandle);
  return {
    rtGpu,
    ok:
      Option.isSome(rtGpu.depthTexture) &&
      resolved === rtGpu.depthTexture.value &&
      spec.getTexCount() === countBefore,
  };
};

const snapshotRtViaSession = (
  device: SpyDevice,
  tracker: ReturnType<typeof createWebGpuTracker>,
  rt: ReturnType<typeof createRenderTarget>,
): void => {
  const session = beginGpuSceneSession(
    device.createCommandEncoder(),
    makePassHost(device, tracker, makeTestState()),
    { target: Option.some(rt), clearColor: [NUM.zero, NUM.zero, NUM.zero, NUM.one] },
  );
  session.finish();
};

const verifyRtDepthHandleAndViewportTextures = (): boolean => {
  let texCount: number = NUM.zero;
  const device = makeSpyDevice(() => {
    texCount += NUM.one;
  });
  const tracker = createWebGpuTracker(device);
  const { depthHandle, rt } = buildDepthOnlyRt();
  const depthCheck = checkDepthHandleBinding(tracker, {
    getTexCount: () => texCount,
    rt,
    depthHandle,
  });
  const distinctHandles = verifyDistinctDefaultHandles(tracker);
  snapshotRtViaSession(device, tracker, rt);
  const vpDepthOk = verifyViewportDepthMatch(tracker, depthCheck.rtGpu.depthTexture);
  tracker.dispose();
  return (
    depthCheck.ok &&
    distinctHandles &&
    vpDepthOk &&
    Option.isNone(tracker.getViewportTexture("depth"))
  );
};

const makeUpdatedShadowMaterial = (
  onTick: (frameId: number) => void,
): ReturnType<typeof createMeshStandardNodeMaterial> => {
  const mat = createMeshStandardNodeMaterial({ id: "skinned-shadow-mat" });
  mat.positionNode = tslFn(() => {
    tslOnObjectUpdate((evt) => {
      onTick(evt.frameId);
    });
    return tslPositionLocal();
  })();
  return mat;
};

const buildShadowTestInput = (
  mat: ReturnType<typeof createMeshStandardNodeMaterial>,
): Readonly<{
  mesh: ReturnType<typeof meshNode>;
  input: Parameters<typeof runGpuShadowPasses>[2];
}> => {
  const mesh = meshNode({
    id: "mech-mesh",
    geometry: makeTriangleGeometry(),
    materialId: mat.id,
    castShadow: true,
    receiveShadow: true,
  });
  const still = createDirectionalShadowCaster({
    id: "still",
    mapSize: NUM.sixteen,
    bias: NUM.biasCustom,
  });
  const live = createDirectionalShadowCaster({
    id: "live",
    mapSize: NUM.sixteen,
    bias: NUM.biasCustom,
  });
  return {
    mesh,
    input: {
      scene: sceneNode({ id: "root", children: [mesh] }),
      camera: makeIdentityCam(),
      materials: { [mat.id]: mat },
      shadowCasters: [still, live],
    },
  };
};

const makeSceneDrawItem = (
  mesh: ReturnType<typeof meshNode>,
  mat: ReturnType<typeof createMeshStandardNodeMaterial>,
): DrawItemArg => ({
  geometry: mesh.geometry,
  material: mat.toDescriptor(),
  modelMatrix: IDENT_MAT,
  topology: "triangle-list",
  indexStart: NUM.zero,
  indexCount: NUM.three,
  hasExplicitRange: false,
  instanceCount: NUM.one,
  renderOrder: NUM.zero,
  castShadow: true,
  sourceObject: mesh,
});

const verifyShadowPipelineForwarding = (
  host: GpuPassHelperHost,
  spec: Readonly<{
    mesh: ReturnType<typeof meshNode>;
    mat: ReturnType<typeof createMeshStandardNodeMaterial>;
    input: Parameters<typeof runGpuShadowPasses>[2];
    shadowOpt: ReturnType<typeof runGpuShadowPasses>;
  }>,
): boolean => {
  if (Option.isNone(spec.shadowOpt)) {
    return false;
  }
  const pipeReq = buildScenePipelineReq(host, {
    item: makeSceneDrawItem(spec.mesh, spec.mat),
    input: spec.input,
    layout: { key: "", extras: [] },
    hasInstanceMatrix: false,
    shadowOpt: spec.shadowOpt,
    customLightNodes: [],
  });
  return (
    spec.shadowOpt.value.bias === NUM.biasCustom &&
    Predicate.isNotUndefined(spec.shadowOpt.value.customShadowNode) &&
    Option.isSome(spec.shadowOpt.value.customShadowNode) &&
    Predicate.isNotUndefined(pipeReq.customShadowNode)
  );
};

const makeShadowTestHost = (): Readonly<{ device: SpyDevice; host: GpuPassHelperHost }> => {
  const device = makeSpyDevice(EffFunction.constVoid);
  const tracker = createWebGpuTracker(device);
  const state = makeTestState();
  state.setShadowMapEnabled(true);
  return { device, host: makePassHost(device, tracker, state) };
};

const verifyShadowUpdatesAndMultiCasterForwarding = (): boolean => {
  const { device, host } = makeShadowTestHost();
  let updateCalls: number = NUM.zero;
  const mat = makeUpdatedShadowMaterial(() => {
    updateCalls += NUM.one;
  });
  const { mesh, input } = buildShadowTestInput(mat);
  const shadowOpt = runGpuShadowPasses(device.createCommandEncoder(), host, input);
  const forwardOk = verifyShadowPipelineForwarding(host, { mesh, mat, input, shadowOpt });
  host.tracker.dispose();
  return updateCalls >= NUM.two && forwardOk;
};

const checkObs = (
  observations: readonly Observation[],
  key: string,
  expectedVal: boolean,
): Verdict => {
  for (const item of observations) {
    if (item.checkpoint === key) {
      if (item.value === expectedVal) {
        return pass;
      }
      return Option.getOrElse(
        Option.fromUndefinedOr(differs(key, key, item.value, expectedVal)),
        () => pass,
      );
    }
  }
  return Option.getOrElse(
    Option.fromUndefinedOr(differs(key, key, false, expectedVal)),
    () => pass,
  );
};

oracleProperty({
  id: "effect-three.renderer.webgpu-shadow-pass-and-rt-depth-binding",
  owns: [
    "src/renderer/webgpu-resources.ts#createWebGpuTracker",
    "src/renderer/webgpu-pass.ts#runGpuShadowPasses",
  ],
  law: {
    statement: AUTHORITY,
    authority: AUTHORITY,
    limits:
      "Spy WebGPU device verifying RT depth handle resolution, viewport textures, shadow pass updates, and dual-caster forwarding.",
  },
  histories: {
    enumerated: [{ caseId: "webgpu-shadow-pass" }],
  },
  model: () => ({ ok: true }),
  driver: (_plan, observe) => {
    observe("rtDepthAndViewport", verifyRtDepthHandleAndViewportTextures());
    observe("shadowUpdatesAndCasters", verifyShadowUpdatesAndMultiCasterForwarding());
  },
  check: (_plan, observations, expected) => {
    for (const key of ["rtDepthAndViewport", "shadowUpdatesAndCasters"] as const) {
      const verdict = checkObs(observations, key, expected.ok);
      if (verdict !== pass) {
        return verdict;
      }
    }
    return pass;
  },
});
