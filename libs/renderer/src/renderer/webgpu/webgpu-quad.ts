import { NOTHING, TRIANGLE_CORNERS, WHOLE, X_OFFSET } from "@effect-three/numbers";
import { Option, Predicate } from "effect";

import { NO_ENVIRONMENT } from "#/renderer/environment/index.ts";
import { packSceneLights } from "#/renderer/frame-state/index.ts";
import { quadMaterialFor, resolveGpuTextureFormat } from "#/renderer/targets/index.ts";
import type { MaterialDescriptor, MaterialInput, RenderTargetHandle } from "#/types.ts";

import { bindUserGroupIfPresent, buildGroup0Entries, invokeDrawHooks } from "./webgpu-draw.ts";
import type { GpuPassHelperHost } from "./webgpu-draw.ts";
import {
  applyGpuRasterValues,
  makeIdentityCameraState,
  mat4Identity,
  packDrawUniforms,
  packLightUniforms,
  packMaterialUniforms,
} from "./webgpu-pack.ts";
import type { CachedGpuPipeline, GpuPipelineRequest } from "./webgpu-resources.ts";
import { beginTargetRenderPass, finishGpuTarget } from "./webgpu-viewport-copy.ts";
import type { WebGpuRenderPassLike } from "./webgpu-viewport-copy.ts";

export type { GpuPipelineRequest } from "./webgpu-pipelines.ts";
export type { PackedLights } from "#/renderer/frame-state/index.ts";

const buildQuadTargetReq = (
  host: GpuPassHelperHost,
  base: GpuPipelineRequest,
  target: RenderTargetHandle,
): GpuPipelineRequest => {
  const rtGpu = host.tracker.ensureRenderTarget(target);
  const firstAtt = target.attachments[X_OFFSET];
  let colorFormat = resolveGpuTextureFormat(target.format);
  if (Predicate.isNotUndefined(firstAtt)) {
    colorFormat = resolveGpuTextureFormat(firstAtt.format);
  }
  const withRt: GpuPipelineRequest = {
    ...base,
    colorFormat,
    attachments: host.state.outputs.attachments(Option.some(target)),
    outputs: host.state.outputs.plan(Option.some(target)),
    hasDepth: Option.isSome(rtGpu.depthTexture),
    samples: rtGpu.samples,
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
      hasAlbedoMap: 0,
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
    environment: NO_ENVIRONMENT,
    lights: emptyLights,
  });
  return host.device.createBindGroup({
    layout: pipe.pipeline.getBindGroupLayout(NOTHING),
    entries,
  });
};

const bindAndDrawQuad = (
  host: GpuPassHelperHost,
  pass: WebGpuRenderPassLike,
  spec: Readonly<{ pipe: CachedGpuPipeline; material: MaterialDescriptor }>,
): void => {
  pass.setPipeline(spec.pipe.pipeline);
  applyGpuRasterValues(pass, spec.material);
  if (spec.pipe.hasGroup0) {
    pass.setBindGroup(NOTHING, buildQuadGroup0(host, spec.pipe, spec.material));
  }
  bindUserGroupIfPresent(host, pass, { pipe: spec.pipe, keyPrefix: "quser" });
  if (Predicate.isNotUndefined(pass.draw)) {
    pass.draw(TRIANGLE_CORNERS, WHOLE, NOTHING, NOTHING);
  }
  pass.end();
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
    opening: host.state.clearing.open(Option.fromNullishOr(spec.target)),
    attachDefaultDepth: false,
  });
  bindAndDrawQuad(host, pass, { pipe, material: spec.material });
  host.device.queue.submit([encoder.finish()]);
  finishGpuTarget(host, Option.fromNullishOr(spec.target));
};

export const runGpuFullscreenQuad = (
  host: GpuPassHelperHost,
  target: RenderTargetHandle | null,
  materialInput: MaterialInput,
): void => {
  const prev = host.state.getActiveRenderTarget();
  host.state.setActiveRenderTarget(Option.fromNullishOr(target));
  const material = quadMaterialFor(target, materialInput);
  const pipeOpt = host.tracker.getPipeline(buildQuadPipelineReq(host, material, target));
  if (Option.isSome(pipeOpt)) {
    encodeQuadDraw(host, pipeOpt.value, { material, target });
  }
  host.state.setActiveRenderTarget(prev);
};
