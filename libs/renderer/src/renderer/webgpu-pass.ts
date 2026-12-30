import { ONE, ZERO } from "@effect-three/core/numbers";
import { Option, Predicate } from "effect";

import type { RenderTargetHandle } from "#/types.ts";

import {
  collectSceneDrawItems,
  collectShadowPassPlan,
  packSceneLights,
  readSceneFogNode,
  shouldRunShadowPass,
} from "./backend-shared.ts";
import type { PackedLights, SceneDrawItem, ShadowPassEntry } from "./backend-shared.ts";
import type {
  SceneRenderInput,
  WebGpuBufferLike,
  WebGpuCommandEncoderLike,
  WebGpuPipelineLike,
  WebGpuRenderPassLike,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "./scene-types.ts";
import { resolveCombinedShadowNode, resolveEffectiveShadowBias } from "./shadow-light-hooks.ts";
import type { CustomLightNodeEntry } from "./shadow-light-hooks.ts";
import { resolveGpuTextureFormat } from "./texture-formats.ts";
import {
  bindMeshVertexBuffers,
  bindUserGroupIfPresent,
  emitGpuIndexedOrMultiDraw,
  invokeDrawHooks,
} from "./webgpu-draw.ts";
import type { ActiveGpuShadowInfo, GpuPassHelperHost } from "./webgpu-draw.ts";
import { packDrawUniforms, packMaterialUniforms } from "./webgpu-pack.ts";
import type { GpuPipelineRequest } from "./webgpu-quad.ts";

export { collectCustomLightNodes } from "./shadow-light-hooks.ts";
export type { CustomLightNodeEntry } from "./shadow-light-hooks.ts";
export {
  beginTargetRenderPass,
  createWebGpuTracker,
  recordGpuViewportTextures,
  runGpuFullscreenQuad,
} from "./webgpu-quad.ts";
export type { WebGpuResourceTracker } from "./webgpu-quad.ts";
export {
  bindMainDrawGroups,
  bindMeshVertexBuffers,
  emitGpuIndexedOrMultiDraw,
  invokeDrawHooks,
} from "./webgpu-draw.ts";
export type { ActiveGpuShadowInfo, GpuPassHelperHost, SceneDrawEncodeSpec } from "./webgpu-draw.ts";

/** @hime5 effect-three.renderer.webgpu-pass.ready-shadow */
interface ReadyGpuShadowEntry {
  readonly entry: ShadowPassEntry;
  readonly depthTexture: WebGpuTextureLike;
}

const resolveShadowDepthFormat = (rt: RenderTargetHandle): WebGpuTextureFormat => {
  if (Option.isSome(rt.depthTexture)) {
    return resolveGpuTextureFormat(rt.depthTexture.value.format);
  }
  return "depth16unorm";
};

const writeShadowGroup0 = (
  host: GpuPassHelperHost,
  pipe: WebGpuPipelineLike,
  spec: Readonly<{
    slot: number;
    item: SceneDrawItem;
    entry: ShadowPassEntry;
    emptyLights: PackedLights;
  }>,
): object => {
  const drawBuf = host.tracker.writeUniform(
    `sdraw:${String(spec.slot)}`,
    packDrawUniforms(spec.item.modelMatrix, spec.entry.lightShadowMatrix, spec.entry.shadowCamera),
  );
  const matBuf = host.tracker.writeUniform(
    `smat:${String(spec.slot)}`,
    packMaterialUniforms({
      material: spec.item.material,
      camera: spec.entry.shadowCamera,
      lights: spec.emptyLights,
      exposure: host.state.getToneMappingExposure(),
      hasAlbedoMap: ZERO,
      width: spec.entry.mapWidth,
      height: spec.entry.mapHeight,
    }),
  );
  return host.device.createBindGroup({
    layout: pipe.getBindGroupLayout(ZERO),
    entries: [
      { binding: ZERO, resource: { kind: "buffer", buffer: drawBuf } },
      { binding: ONE, resource: { kind: "buffer", buffer: matBuf } },
    ],
  });
};

const resolveShadowInstBuf = (
  host: GpuPassHelperHost,
  slot: number,
  mats: Float32Array | undefined,
): Option.Option<WebGpuBufferLike> => {
  if (Predicate.isNotUndefined(mats) && mats.byteLength > ZERO) {
    return Option.some(host.tracker.writeInstanceBuffer(`sinst:${String(slot)}`, mats));
  }
  return Option.none();
};

const encodeShadowDrawItem = (
  host: GpuPassHelperHost,
  pass: WebGpuRenderPassLike,
  spec: Readonly<{
    slot: number;
    item: SceneDrawItem;
    entry: ShadowPassEntry;
    depthFmt: WebGpuTextureFormat;
    emptyLights: PackedLights;
  }>,
): void => {
  const geomBufs = host.tracker.getGeometryBuffers(spec.item.geometry, spec.item.geometryKey);
  const instBuf = resolveShadowInstBuf(host, spec.slot, spec.item.instanceMatrices);
  const shadowPipe = host.tracker.getShadowPipeline({
    material: spec.item.material,
    layout: geomBufs.schema,
    depthFormat: spec.depthFmt,
    hasInstanceMatrix: Option.isSome(instBuf),
  });
  invokeDrawHooks(host, spec.item.material, {
    onObjectUpdates: shadowPipe.onObjectUpdates,
    sourceObject: spec.item.sourceObject,
  });
  pass.setPipeline(shadowPipe.pipeline);
  pass.setBindGroup(ZERO, writeShadowGroup0(host, shadowPipe.pipeline, spec));
  bindUserGroupIfPresent(host, pass, { pipe: shadowPipe, keyPrefix: `suser:${String(spec.slot)}` });
  bindMeshVertexBuffers(pass, geomBufs, instBuf);
  emitGpuIndexedOrMultiDraw(pass, spec.item, geomBufs.getIndexCount());
};

const encodeAllShadowEntryDraws = (
  host: GpuPassHelperHost,
  pass: WebGpuRenderPassLike,
  spec: Readonly<{
    draws: readonly SceneDrawItem[];
    entry: ShadowPassEntry;
    slotBase: number;
    emptyLights: PackedLights;
  }>,
): void => {
  const depthFmt = resolveShadowDepthFormat(spec.entry.renderTarget);
  for (let idx = ZERO; idx < spec.draws.length; idx += ONE) {
    const item = spec.draws[idx];
    if (Predicate.isNotUndefined(item)) {
      encodeShadowDrawItem(host, pass, {
        slot: spec.slotBase + idx,
        item,
        entry: spec.entry,
        depthFmt,
        emptyLights: spec.emptyLights,
      });
    }
  }
};

const beginShadowDepthPass = (
  encoder: WebGpuCommandEncoderLike,
  depthTex: WebGpuTextureLike,
): WebGpuRenderPassLike => {
  const depthView = depthTex.createView({ dimension: "2d" });
  return encoder.beginRenderPass({
    colorView: depthView,
    clearColor: [ZERO, ZERO, ZERO, ONE],
    depthView,
    depthOnly: true,
  });
};

const runSingleShadowEntry = (
  encoder: WebGpuCommandEncoderLike,
  host: GpuPassHelperHost,
  spec: Readonly<{
    entry: ShadowPassEntry;
    input: SceneRenderInput;
    slotBase: number;
    emptyLights: PackedLights;
  }>,
): number => {
  const rtGpu = host.tracker.ensureRenderTarget(spec.entry.renderTarget);
  if (Option.isNone(rtGpu.depthTexture)) {
    return spec.slotBase;
  }
  const draws = collectSceneDrawItems(spec.input, {
    castShadowOnly: true,
    layerMaskOverride: spec.entry.layerMask,
  });
  const pass = beginShadowDepthPass(encoder, rtGpu.depthTexture.value);
  encodeAllShadowEntryDraws(host, pass, { ...spec, draws });
  pass.end();
  spec.entry.markRendered();
  host.tracker.markShadowRendered(spec.entry.id);
  return spec.slotBase + draws.length;
};

const finalizeActiveGpuShadow = (
  ready: readonly ReadyGpuShadowEntry[],
): Option.Option<ActiveGpuShadowInfo> => {
  const primary = ready[ZERO];
  if (Predicate.isUndefined(primary)) {
    return Option.none();
  }
  const entries: ShadowPassEntry[] = [];
  for (const item of ready) {
    entries.push(item.entry);
  }
  return Option.some({
    lightShadowMatrix: primary.entry.lightShadowMatrix,
    depthTexture: primary.depthTexture,
    depthDescriptor: primary.entry.renderTarget.depthTexture,
    bias: resolveEffectiveShadowBias(primary.entry),
    customShadowNode: resolveCombinedShadowNode(entries),
  });
};

const runShadowPlanLoop = (
  encoder: WebGpuCommandEncoderLike,
  host: GpuPassHelperHost,
  spec: Readonly<{ plan: readonly ShadowPassEntry[]; input: SceneRenderInput }>,
): Option.Option<ActiveGpuShadowInfo> => {
  const emptyLights = packSceneLights([]);
  let slotBase = ZERO;
  const ready: ReadyGpuShadowEntry[] = [];
  for (const entry of spec.plan) {
    const rtGpu = host.tracker.ensureRenderTarget(entry.renderTarget);
    if (entry.needsRender) {
      slotBase = runSingleShadowEntry(encoder, host, {
        entry,
        input: spec.input,
        slotBase,
        emptyLights,
      });
    }
    if (Option.isSome(rtGpu.depthTexture) && host.tracker.isShadowRendered(entry.id)) {
      ready.push({ entry, depthTexture: rtGpu.depthTexture.value });
    }
  }
  return finalizeActiveGpuShadow(ready);
};

export const runGpuShadowPasses = (
  encoder: WebGpuCommandEncoderLike,
  host: GpuPassHelperHost,
  input: SceneRenderInput,
): Option.Option<ActiveGpuShadowInfo> => {
  if (!shouldRunShadowPass(host.state, input)) {
    return Option.none();
  }
  const plan = collectShadowPassPlan(input.lights, input.shadowCasters, {
    store: host.state.shadowTargets,
    depthMode: "webgpu-zero-to-one",
  });
  return runShadowPlanLoop(encoder, host, { plan, input });
};

const attachActiveRtFields = (
  host: GpuPassHelperHost,
  base: GpuPipelineRequest,
): GpuPipelineRequest => {
  const activeRt = host.state.getActiveRenderTarget();
  if (Option.isNone(activeRt)) {
    return base;
  }
  const rtGpu = host.tracker.ensureRenderTarget(activeRt.value);
  const withRt: GpuPipelineRequest = {
    ...base,
    attachments: activeRt.value.attachments,
    hasDepth: Option.isSome(rtGpu.depthTexture),
  };
  if (Option.isSome(rtGpu.depthFormat)) {
    return { ...withRt, depthFormat: rtGpu.depthFormat.value };
  }
  return withRt;
};

const readCustomShadowNode = (
  shadowOpt: Option.Option<ActiveGpuShadowInfo>,
): Option.Option<NonNullable<GpuPipelineRequest["customShadowNode"]>> => {
  if (Option.isNone(shadowOpt)) {
    return Option.none();
  }
  const customOpt = shadowOpt.value.customShadowNode;
  if (Predicate.isUndefined(customOpt)) {
    return Option.none();
  }
  return customOpt;
};

const attachSceneHooks = (
  base: GpuPipelineRequest,
  spec: Readonly<{
    input: SceneRenderInput;
    shadowOpt: Option.Option<ActiveGpuShadowInfo>;
    customLightNodes: readonly CustomLightNodeEntry[];
  }>,
): GpuPipelineRequest => {
  let req = base;
  const fogNode = readSceneFogNode(spec.input.scene, spec.input.sceneFogNode);
  if (Predicate.isNotUndefined(fogNode)) {
    req = { ...req, sceneFogNode: fogNode };
  }
  const shadowNode = readCustomShadowNode(spec.shadowOpt);
  if (Option.isSome(shadowNode)) {
    req = { ...req, customShadowNode: shadowNode.value };
  }
  if (spec.customLightNodes.length > ZERO) {
    req = { ...req, customLightNodes: spec.customLightNodes };
  }
  return req;
};

export const buildScenePipelineReq = (
  host: GpuPassHelperHost,
  spec: Readonly<{
    item: SceneDrawItem;
    input: SceneRenderInput;
    layout: ReturnType<GpuPassHelperHost["tracker"]["getGeometryBuffers"]>["schema"];
    hasInstanceMatrix: boolean;
    shadowOpt: Option.Option<ActiveGpuShadowInfo>;
    customLightNodes: readonly CustomLightNodeEntry[];
  }>,
): GpuPipelineRequest => {
  const withRt = attachActiveRtFields(host, {
    material: spec.item.material,
    toneMapping: host.state.getToneMapping(),
    colorFormat: host.format,
    layout: spec.layout,
    topology: spec.item.topology,
    prewarm: host.state.prewarm,
    hasInstanceMatrix: spec.hasInstanceMatrix,
    hasShadowMap: Option.isSome(spec.shadowOpt),
    hasDepth: true,
  });
  return attachSceneHooks(withRt, {
    input: spec.input,
    shadowOpt: spec.shadowOpt,
    customLightNodes: spec.customLightNodes,
  });
};
