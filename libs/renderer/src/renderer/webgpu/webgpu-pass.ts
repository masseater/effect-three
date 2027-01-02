import { NOTHING, NO_ITEMS, STEP, WHOLE } from "@effect-three/numbers";
import { Option, Predicate } from "effect";

import { collectSceneDrawItems, isMirrored } from "#/renderer/scene-collect/index.ts";
import type {
  SceneDrawItem,
  SceneRenderInput,
  WebGpuBufferLike,
  WebGpuCommandEncoderLike,
  WebGpuPipelineLike,
  WebGpuRenderPassLike,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "#/renderer/scene-input/index.ts";
import { planShadows, sceneNodesFor, shadowCasterMaterial } from "#/renderer/shadow/index.ts";
import type { CustomLightNodeEntry, ShadowPassEntry } from "#/renderer/shadow/index.ts";
import { resolveGpuTextureFormat } from "#/renderer/targets/index.ts";
import type { RenderTargetHandle } from "#/types.ts";

import {
  bindMeshVertexBuffers,
  bindUserGroupIfPresent,
  emitGpuIndexedOrMultiDraw,
  invokeDrawHooks,
} from "./webgpu-draw.ts";
import type { GpuPassHelperHost } from "./webgpu-draw.ts";
import {
  measureScreen,
  packMaterialUniforms,
  packSceneLights,
  packSurfaceDraw,
} from "./webgpu-pack.ts";
import { runGpuFullscreenQuad } from "./webgpu-quad.ts";
import type { GpuPipelineRequest, PackedLights } from "./webgpu-quad.ts";

export {
  beginGpuSceneSession,
  copyGpuFrameToTexture,
  finishGpuTarget,
} from "./webgpu-viewport-copy.ts";
export {
  bindMainDrawGroups,
  bindMeshVertexBuffers,
  emitGpuIndexedOrMultiDraw,
  invokeDrawHooks,
} from "./webgpu-draw.ts";
export { collectCustomLightNodes } from "#/renderer/shadow/index.ts";
export {
  collectSceneDrawItems,
  countDrawItemInstances,
  sceneViews,
} from "#/renderer/scene-collect/index.ts";
export { createWebGpuTracker } from "./webgpu-resources.ts";
export { runGpuFullscreenQuad } from "./webgpu-quad.ts";
export { writeGpuCubeFace } from "./webgpu-mip-blit.ts";
export type { CustomLightNodeEntry } from "#/renderer/shadow/index.ts";
export type { GpuPassHelperHost, SceneDrawEncodeSpec } from "./webgpu-draw.ts";
export type { GpuScenePassSession } from "./webgpu-viewport-copy.ts";
export type { SceneView } from "#/renderer/scene-collect/index.ts";
export type { WebGpuResourceTracker } from "./webgpu-resources.ts";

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
    packSurfaceDraw({
      item: spec.item,
      viewProj: spec.entry.viewProjection,
      camera: spec.entry.shadowCamera,
      screen: measureScreen(host.state, spec.entry.renderTarget),
    }),
  );
  const matBuf = host.tracker.writeUniform(
    `smat:${String(spec.slot)}`,
    packMaterialUniforms({
      material: spec.item.material,
      camera: spec.entry.shadowCamera,
      lights: spec.emptyLights,
      exposure: host.state.getToneMappingExposure(),
      hasAlbedoMap: 0,
      width: spec.entry.renderTarget.width,
      height: spec.entry.renderTarget.height,
    }),
  );
  return host.device.createBindGroup({
    layout: pipe.getBindGroupLayout(NOTHING),
    entries: [
      { binding: 0, resource: { kind: "buffer", buffer: drawBuf } },
      { binding: 1, resource: { kind: "buffer", buffer: matBuf } },
    ],
  });
};

const resolveShadowInstBuf = (
  host: GpuPassHelperHost,
  slot: number,
  mats: Float32Array | undefined,
): Option.Option<WebGpuBufferLike> => {
  if (Predicate.isNotUndefined(mats) && mats.byteLength > NO_ITEMS) {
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
    material: shadowCasterMaterial(spec.item.material, spec.entry.casters),
    layout: geomBufs.schema,
    depthFormat: spec.depthFmt,
    topology: spec.item.topology,
    hasInstanceMatrix: Option.isSome(instBuf),
    isMirrored: isMirrored(spec.item),
  });
  invokeDrawHooks(host, spec.item.material, {
    onObjectUpdates: shadowPipe.onObjectUpdates,
    sourceObject: spec.item.sourceObject,
  });
  pass.setPipeline(shadowPipe.pipeline);
  pass.setBindGroup(NOTHING, writeShadowGroup0(host, shadowPipe.pipeline, spec));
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
  for (let idx = 0; idx < spec.draws.length; idx += STEP) {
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
  face: Option.Option<number>,
): WebGpuRenderPassLike => {
  const baseArrayLayer = Option.getOrElse(face, () => NOTHING);
  const depthView = depthTex.createView({ dimension: "2d", baseArrayLayer, arrayLayerCount: 1 });
  return encoder.beginRenderPass({
    colorView: depthView,
    clearColor: [NOTHING, NOTHING, NOTHING, WHOLE],
    depthView,
    depthOnly: true,
  });
};

/** @hime5 effect-three.renderer.webgpu-pass.shadow-run */
interface ShadowEntryRun {
  readonly entry: ShadowPassEntry;
  readonly input: SceneRenderInput;
  readonly slotBase: number;
  readonly emptyLights: PackedLights;
}

const submitShadowDepth = (
  host: GpuPassHelperHost,
  depthTex: WebGpuTextureLike,
  spec: ShadowEntryRun,
): number => {
  const { shadowCamera, casters, layerMask, face, renderTarget } = spec.entry;
  const draws = collectSceneDrawItems(
    { ...spec.input, camera: shadowCamera },
    {
      casters,
      layerMaskOverride: layerMask,
      recordings: host.state.recordings.of(Option.some(renderTarget), renderTarget),
    },
  );
  const encoder = host.device.createCommandEncoder();
  const pass = beginShadowDepthPass(encoder, depthTex, face);
  encodeAllShadowEntryDraws(host, pass, { ...spec, draws });
  pass.end();
  host.device.queue.submit([encoder.finish()]);
  return spec.slotBase + draws.length;
};

const runSingleShadowEntry = (host: GpuPassHelperHost, spec: ShadowEntryRun): number => {
  const rtGpu = host.tracker.ensureRenderTarget(spec.entry.renderTarget);
  if (Option.isNone(rtGpu.depthTexture)) {
    return spec.slotBase;
  }
  const nextSlot = submitShadowDepth(host, rtGpu.depthTexture.value, spec);
  for (const { target, material } of spec.entry.blurPasses) {
    runGpuFullscreenQuad(host, target, material);
  }
  spec.entry.markRendered();
  return nextSlot;
};

export const runGpuShadowPasses = (
  host: GpuPassHelperHost,
  input: SceneRenderInput,
): readonly CustomLightNodeEntry[] => {
  const { entries, lightNodes } = planShadows(host.state, input, "bottom-first");
  const emptyLights = packSceneLights([]);
  let slotBase = 0;
  for (const entry of entries) {
    if (entry.needsRender) {
      slotBase = runSingleShadowEntry(host, { entry, input, slotBase, emptyLights });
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
    attachments: host.state.outputs.attachments(activeRt),
    outputs: host.state.outputs.plan(activeRt),
    hasDepth: Option.isSome(rtGpu.depthTexture),
    samples: rtGpu.samples,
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
    isMirrored: isMirrored(spec.item),
    hasDepth: true,
    depthFormat: host.state.depthFormat,
    ...sceneNodesFor(spec, host.state.liveFog),
  });
