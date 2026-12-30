import { ONE, THREE, ZERO } from "@effect-three/core/numbers";
import { mat4Identity } from "@effect-three/math/math";
import { Option, Predicate } from "effect";

import type { MaterialDescriptor, MaterialInput, RenderTargetHandle } from "#/types.ts";

import { normalizeMaterialInput, packSceneLights } from "./backend-shared.ts";
import type { WebGpuCommandEncoderLike, WebGpuRenderPassLike } from "./scene-types.ts";
import { resolveGpuTextureFormat } from "./texture-formats.ts";
import {
  applyGpuViewportIfSet,
  bindUserGroupIfPresent,
  buildColorAttachmentViews,
  buildGroup0Entries,
  invokeDrawHooks,
} from "./webgpu-draw.ts";
import type { GpuPassHelperHost } from "./webgpu-draw.ts";
import {
  makeIdentityCameraState,
  packDrawUniforms,
  packLightUniforms,
  packMaterialUniforms,
} from "./webgpu-pack.ts";
import type { CachedGpuPipeline, GpuPipelineRequest } from "./webgpu-resources.ts";

export { createWebGpuTracker } from "./webgpu-resources.ts";
export type { GpuPipelineRequest, WebGpuResourceTracker } from "./webgpu-resources.ts";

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

export const recordGpuViewportTextures = (
  host: GpuPassHelperHost,
  target: Option.Option<RenderTargetHandle>,
): void => {
  if (Option.isSome(target)) {
    const rtGpu = host.tracker.ensureRenderTarget(target.value);
    host.tracker.setViewportTextures(
      Option.fromUndefinedOr(rtGpu.colorTextures[ZERO]),
      rtGpu.depthTexture,
    );
    return;
  }
  const size = host.currentSize();
  const targets = host.tracker.ensureTargets(size.width, size.height, host.format);
  host.tracker.setViewportTextures(
    Option.some(host.activeColorTexture(size)),
    Option.some(targets.depthTexture),
  );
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
