import { ONE, THREE, ZERO } from "@effect-three/core/numbers";
import { mat4Identity } from "@effect-three/math/math";
import { Option, Predicate } from "effect";

import type { MaterialDescriptor, MaterialInput, RenderTargetHandle } from "#/types.ts";

import {
  collectSceneDrawItems,
  collectShadowPassPlan,
  normalizeMaterialInput,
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
} from "./scene-types.ts";
import { resolveGpuTextureFormat } from "./texture-formats.ts";
import {
  applyGpuViewportIfSet,
  bindMeshVertexBuffers,
  bindUserGroupIfPresent,
  buildColorAttachmentViews,
  buildGroup0Entries,
  emitGpuIndexedOrMultiDraw,
  invokeDrawHooks,
} from "./webgpu-draw.ts";
import type { ActiveGpuShadowInfo, GpuPassHelperHost } from "./webgpu-draw.ts";
import {
  DEFAULT_SHADOW_BIAS,
  makeIdentityCameraState,
  packDrawUniforms,
  packLightUniforms,
  packMaterialUniforms,
} from "./webgpu-pack.ts";
import type { CachedGpuPipeline, GpuPipelineRequest } from "./webgpu-resources.ts";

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
    onObjectUpdates: [],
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
  depthTex: ReturnType<GpuPassHelperHost["tracker"]["getWhiteTexture"]>,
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

const buildShadowInfoIfReady = (
  host: GpuPassHelperHost,
  entry: ShadowPassEntry,
  rtGpu: ReturnType<GpuPassHelperHost["tracker"]["ensureRenderTarget"]>,
): Option.Option<ActiveGpuShadowInfo> => {
  if (Option.isNone(rtGpu.depthTexture) || !host.tracker.isShadowRendered(entry.id)) {
    return Option.none();
  }
  return Option.some({
    lightShadowMatrix: entry.lightShadowMatrix,
    depthTexture: rtGpu.depthTexture.value,
    depthDescriptor: entry.renderTarget.depthTexture,
    bias: DEFAULT_SHADOW_BIAS,
  });
};

const runShadowPlanLoop = (
  encoder: WebGpuCommandEncoderLike,
  host: GpuPassHelperHost,
  spec: Readonly<{ plan: readonly ShadowPassEntry[]; input: SceneRenderInput }>,
): Option.Option<ActiveGpuShadowInfo> => {
  const emptyLights = packSceneLights([]);
  let slotBase = ZERO;
  let activeShadow: Option.Option<ActiveGpuShadowInfo> = Option.none();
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
    if (Option.isNone(activeShadow)) {
      activeShadow = buildShadowInfoIfReady(host, entry, rtGpu);
    }
  }
  return activeShadow;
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

const buildQuadTargetReq = (
  host: GpuPassHelperHost,
  base: GpuPipelineRequest,
  target: RenderTargetHandle,
): GpuPipelineRequest => {
  const rtGpu = host.tracker.ensureRenderTarget(target);
  const firstAtt = target.attachments[ZERO];
  let colorFormat = resolveGpuTextureFormat(target.format);
  if (Predicate.isNotUndefined(firstAtt)) {
    colorFormat = resolveGpuTextureFormat(firstAtt.format);
  }
  const withRt: GpuPipelineRequest = {
    ...base,
    colorFormat,
    attachments: target.attachments,
    hasDepth: Option.isSome(rtGpu.depthTexture),
  };
  if (Option.isSome(rtGpu.depthFormat)) {
    return { ...withRt, depthFormat: rtGpu.depthFormat.value };
  }
  return withRt;
};

const buildQuadPipelineReq = (
  host: GpuPassHelperHost,
  material: MaterialDescriptor,
  target: RenderTargetHandle | null,
): GpuPipelineRequest => {
  const base: GpuPipelineRequest = {
    material,
    toneMapping: host.state.getToneMapping(),
    colorFormat: host.format,
    layout: { key: "", extras: [] },
    topology: "triangle-list",
    prewarm: host.state.prewarm,
    fullscreenQuad: true,
    hasDepth: false,
  };
  if (Predicate.isNotNull(target)) {
    return buildQuadTargetReq(host, base, target);
  }
  return base;
};

const buildQuadGroup0 = (
  host: GpuPassHelperHost,
  pipe: CachedGpuPipeline,
  material: MaterialDescriptor,
): object => {
  const size = host.currentSize();
  const cam = makeIdentityCameraState();
  const emptyLights = packSceneLights([]);
  const drawBuf = host.tracker.writeUniform(
    "qdraw",
    packDrawUniforms(mat4Identity(), mat4Identity(), cam),
  );
  const matBuf = host.tracker.writeUniform(
    "qmat",
    packMaterialUniforms({
      material,
      camera: cam,
      lights: emptyLights,
      exposure: host.state.getToneMappingExposure(),
      hasAlbedoMap: ZERO,
      width: size.width,
      height: size.height,
    }),
  );
  const lightBuf = host.tracker.writeUniform("light", packLightUniforms(emptyLights));
  const entries = buildGroup0Entries(host, {
    pipe,
    drawBuf,
    matBuf,
    lightBuf,
    albedoTex: host.tracker.getWhiteTexture(),
    albedoSampler: host.tracker.getSampler(),
    shadowOpt: Option.none(),
  });
  return host.device.createBindGroup({ layout: pipe.pipeline.getBindGroupLayout(ZERO), entries });
};

const bindAndDrawQuad = (
  host: GpuPassHelperHost,
  pass: WebGpuRenderPassLike,
  spec: Readonly<{ pipe: CachedGpuPipeline; material: MaterialDescriptor }>,
): void => {
  pass.setPipeline(spec.pipe.pipeline);
  if (spec.pipe.hasGroup0) {
    pass.setBindGroup(ZERO, buildQuadGroup0(host, spec.pipe, spec.material));
  }
  bindUserGroupIfPresent(host, pass, { pipe: spec.pipe, keyPrefix: "quser" });
  if (Predicate.isNotUndefined(pass.draw)) {
    pass.draw(THREE, ONE, ZERO, ZERO);
  }
  pass.end();
};

const beginCustomRtPass = (
  encoder: WebGpuCommandEncoderLike,
  host: GpuPassHelperHost,
  spec: Readonly<{
    rt: RenderTargetHandle;
    clearColor: readonly [number, number, number, number];
  }>,
): WebGpuRenderPassLike => {
  const rtGpu = host.tracker.ensureRenderTarget(spec.rt);
  const attachments = buildColorAttachmentViews(rtGpu.colorTextures, spec.clearColor);
  const depthView = Option.match(rtGpu.depthTexture, {
    onNone: (): object => ({}),
    onSome: (tex): object => tex.createView({ dimension: "2d" }),
  });
  const colorView = Option.getOrElse(Option.fromUndefinedOr(attachments[ZERO]), () => ({
    view: depthView,
    clearColor: spec.clearColor,
  })).view;
  const pass = encoder.beginRenderPass({
    colorView,
    clearColor: spec.clearColor,
    depthView,
    colorAttachments: attachments,
    depthOnly: attachments.length === ZERO,
  });
  applyGpuViewportIfSet(pass, host.state.getActiveViewport());
  return pass;
};

export const beginTargetRenderPass = (
  encoder: WebGpuCommandEncoderLike,
  host: GpuPassHelperHost,
  spec: Readonly<{
    target: Option.Option<RenderTargetHandle>;
    clearColor: readonly [number, number, number, number];
    attachDefaultDepth: boolean;
  }>,
): WebGpuRenderPassLike => {
  if (Option.isSome(spec.target)) {
    return beginCustomRtPass(encoder, host, {
      rt: spec.target.value,
      clearColor: spec.clearColor,
    });
  }
  const size = host.currentSize();
  let depthView: object = {};
  if (spec.attachDefaultDepth) {
    const targets = host.tracker.ensureTargets(size.width, size.height, host.format);
    depthView = targets.depthTexture.createView({ dimension: "2d" });
  }
  const pass = encoder.beginRenderPass({
    colorView: host.activeColorTexture(size).createView({ dimension: "2d" }),
    clearColor: spec.clearColor,
    depthView,
  });
  applyGpuViewportIfSet(pass, host.state.getActiveViewport());
  return pass;
};

const encodeQuadDraw = (
  host: GpuPassHelperHost,
  pipe: CachedGpuPipeline,
  spec: Readonly<{ material: MaterialDescriptor; target: RenderTargetHandle | null }>,
): void => {
  invokeDrawHooks(host, spec.material, {
    onObjectUpdates: pipe.onObjectUpdates,
    sourceObject: spec.target,
  });
  const encoder = host.device.createCommandEncoder();
  const pass = beginTargetRenderPass(encoder, host, {
    target: Option.fromNullishOr(spec.target),
    clearColor: [ZERO, ZERO, ZERO, ONE],
    attachDefaultDepth: false,
  });
  bindAndDrawQuad(host, pass, { pipe, material: spec.material });
  host.device.queue.submit([encoder.finish()]);
};

export const runGpuFullscreenQuad = (
  host: GpuPassHelperHost,
  target: RenderTargetHandle | null,
  materialInput: MaterialInput,
): void => {
  const prev = host.state.getActiveRenderTarget();
  host.state.setActiveRenderTarget(Option.fromNullishOr(target));
  const material = normalizeMaterialInput(materialInput);
  const pipeOpt = host.tracker.getPipeline(buildQuadPipelineReq(host, material, target));
  if (Option.isSome(pipeOpt)) {
    encodeQuadDraw(host, pipeOpt.value, { material, target });
  }
  host.state.setActiveRenderTarget(prev);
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
    hasShadowMap: boolean;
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
    hasShadowMap: spec.hasShadowMap,
    hasDepth: true,
  });
  const fogNode = readSceneFogNode(spec.input.scene, spec.input.sceneFogNode);
  if (Predicate.isNotUndefined(fogNode)) {
    return { ...withRt, sceneFogNode: fogNode };
  }
  return withRt;
};

export { createWebGpuTracker } from "./webgpu-resources.ts";
export type { WebGpuResourceTracker } from "./webgpu-resources.ts";
export {
  bindMainDrawGroups,
  bindMeshVertexBuffers,
  emitGpuIndexedOrMultiDraw,
  invokeDrawHooks,
} from "./webgpu-draw.ts";
export type { ActiveGpuShadowInfo, GpuPassHelperHost, SceneDrawEncodeSpec } from "./webgpu-draw.ts";
