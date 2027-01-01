import { ONE, ZERO } from "@effect-three/core/numbers";
import { Option, Predicate } from "effect";

import type { RenderTargetHandle } from "#/types.ts";

import { collectSceneDrawItems, planShadows, packSceneLights } from "./backend-shared.ts";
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
import { sceneNodesFor } from "./shadow-light-hooks.ts";
import type { CustomLightNodeEntry } from "./shadow-light-hooks.ts";
import { resolveGpuTextureFormat } from "./texture-formats.ts";
import {
  bindMeshVertexBuffers,
  bindUserGroupIfPresent,
  emitGpuIndexedOrMultiDraw,
  invokeDrawHooks,
} from "./webgpu-draw.ts";
import type { GpuPassHelperHost } from "./webgpu-draw.ts";
import { packDrawUniforms, packMaterialUniforms } from "./webgpu-pack.ts";
import type { GpuPipelineRequest } from "./webgpu-quad.ts";

export { collectCustomLightNodes } from "./shadow-light-hooks.ts";
export type { CustomLightNodeEntry } from "./shadow-light-hooks.ts";
export { beginGpuSceneSession, createWebGpuTracker, runGpuFullscreenQuad } from "./webgpu-quad.ts";
export type { GpuScenePassSession, WebGpuResourceTracker } from "./webgpu-quad.ts";
export {
  bindMainDrawGroups,
  bindMeshVertexBuffers,
  emitGpuIndexedOrMultiDraw,
  invokeDrawHooks,
} from "./webgpu-draw.ts";
export type { GpuPassHelperHost, SceneDrawEncodeSpec } from "./webgpu-draw.ts";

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
    packDrawUniforms(spec.item.modelMatrix, spec.entry.viewProjection, spec.entry.shadowCamera),
  );
  const matBuf = host.tracker.writeUniform(
    `smat:${String(spec.slot)}`,
    packMaterialUniforms({
      material: spec.item.material,
      camera: spec.entry.shadowCamera,
      lights: spec.emptyLights,
      exposure: host.state.getToneMappingExposure(),
      hasAlbedoMap: ZERO,
      width: spec.entry.renderTarget.width,
      height: spec.entry.renderTarget.height,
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
  const draws = collectSceneDrawItems(
    { ...spec.input, camera: spec.entry.shadowCamera },
    {
      castShadowOnly: true,
      layerMaskOverride: spec.entry.layerMask,
    },
  );
  const pass = beginShadowDepthPass(encoder, rtGpu.depthTexture.value);
  encodeAllShadowEntryDraws(host, pass, { ...spec, draws });
  pass.end();
  spec.entry.markRendered();
  return spec.slotBase + draws.length;
};

export const runGpuShadowPasses = (
  encoder: WebGpuCommandEncoderLike,
  host: GpuPassHelperHost,
  input: SceneRenderInput,
): readonly CustomLightNodeEntry[] => {
  const { entries, lightNodes } = planShadows(host.state, input);
  const emptyLights = packSceneLights([]);
  let slotBase = ZERO;
  for (const entry of entries) {
    if (entry.needsRender) {
      slotBase = runSingleShadowEntry(encoder, host, { entry, input, slotBase, emptyLights });
    }
  }
  return lightNodes;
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

export const buildScenePipelineReq = (
  host: GpuPassHelperHost,
  spec: Readonly<{
    item: SceneDrawItem;
    input: SceneRenderInput;
    layout: ReturnType<GpuPassHelperHost["tracker"]["getGeometryBuffers"]>["schema"];
    hasInstanceMatrix: boolean;
    shadowNodes: readonly CustomLightNodeEntry[];
    customLightNodes: readonly CustomLightNodeEntry[];
  }>,
): GpuPipelineRequest =>
  attachActiveRtFields(host, {
    material: spec.item.material,
    toneMapping: host.state.getToneMapping(),
    colorFormat: host.format,
    layout: spec.layout,
    topology: spec.item.topology,
    prewarm: host.state.prewarm,
    hasInstanceMatrix: spec.hasInstanceMatrix,
    hasDepth: true,
    ...sceneNodesFor(spec),
  });
