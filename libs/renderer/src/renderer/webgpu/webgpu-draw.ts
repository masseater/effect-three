import { NOTHING, NO_ITEMS, STEP, WHOLE } from "@effect-three/numbers";
import { Number as EffNumber, Option, Predicate } from "effect";

import { countPrimitives, resolveDrawIndexRangeCount } from "#/renderer/frame-state/index.ts";
import type { PackedLights, RendererRuntimeState } from "#/renderer/frame-state/index.ts";
import { resolveAlbedoTexture } from "#/renderer/scene-collect/index.ts";
import type {
  SceneDrawItem,
  SceneRenderInput,
  WebGpuBindEntry,
  WebGpuBufferLike,
  WebGpuDeviceLike,
  WebGpuPipelineLike,
  WebGpuRenderPassLike,
  WebGpuTextureFormat,
  WebGpuTextureLike,
  WebGpuTextureViewDescriptor,
} from "#/renderer/scene-input/index.ts";
import { packUserUniformsBuffer } from "#/renderer/surface-nodes/index.ts";
import { DEPTH_FORMATS } from "#/renderer/targets/index.ts";
import type {
  CameraState,
  Mat4,
  MaterialDescriptor,
  TextureDescriptor,
  ViewportRect,
} from "#/types.ts";

import {
  applyGpuRasterValues,
  areaTableEntries,
  dfgLutEntries,
  environmentEntries,
  measureScreen,
  packMaterialUniforms,
  packSurfaceDraw,
  resolveUserTextureTarget,
} from "./webgpu-pack.ts";
import type { EnvironmentUniforms } from "./webgpu-pack.ts";
import type {
  CachedGpuPipeline,
  GpuUserTextureKind,
  WebGpuResourceTracker,
} from "./webgpu-resources.ts";

/** @hime5 effect-three.renderer.webgpu-draw.host */
export interface GpuPassHelperHost {
  readonly device: WebGpuDeviceLike;
  readonly tracker: WebGpuResourceTracker;
  readonly state: RendererRuntimeState;
  readonly format: WebGpuTextureFormat;
  readonly activeColorTexture: (
    size: Readonly<{ width: number; height: number }>,
  ) => WebGpuTextureLike;
  readonly currentSize: () => Readonly<{ width: number; height: number }>;
}

/** @hime5 effect-three.renderer.webgpu-draw.user-pipe */
export interface UserBindingPipeline {
  readonly pipeline: WebGpuPipelineLike;
  readonly userUniforms: CachedGpuPipeline["userUniforms"];
  readonly userTextures: CachedGpuPipeline["userTextures"];
  readonly hasGroup1: boolean;
}

/** @hime5 effect-three.renderer.webgpu-draw.scene-draw-spec */
export interface SceneDrawEncodeSpec {
  readonly slot: number;
  readonly item: SceneDrawItem;
  readonly input: SceneRenderInput;
  readonly camera: CameraState;
  readonly viewProj: Mat4;
  readonly lights: PackedLights;
  readonly lightBuf: WebGpuBufferLike;
  readonly environment: EnvironmentUniforms;
  readonly size: Readonly<{ width: number; height: number }>;
}

type GeomBuffersRef = ReturnType<WebGpuResourceTracker["getGeometryBuffers"]>;

const emitMultiGpuSlices = (
  pass: WebGpuRenderPassLike,
  item: SceneDrawItem,
  totalIndices: number,
): number => {
  let prims = 0;
  for (const slice of item.multiRanges ?? []) {
    const cnt = EffNumber.clamp(totalIndices - slice.start, {
      minimum: 0,
      maximum: slice.count,
    });
    pass.drawIndexed(cnt, slice.instanceCount, slice.start, NOTHING, NOTHING);
    prims += countPrimitives(item.topology, cnt) * slice.instanceCount;
  }
  return prims;
};

export const emitGpuIndexedOrMultiDraw = (
  pass: WebGpuRenderPassLike,
  item: SceneDrawItem,
  totalIndices: number,
): number => {
  if (Predicate.isNotUndefined(item.multiRanges) && item.multiRanges.length > NO_ITEMS) {
    return emitMultiGpuSlices(pass, item, totalIndices);
  }
  const count = resolveDrawIndexRangeCount(item, totalIndices);
  pass.drawIndexed(count, item.instanceCount, item.indexStart, NOTHING, NOTHING);
  return countPrimitives(item.topology, count) * item.instanceCount;
};

export const applyGpuViewportIfSet = (
  pass: WebGpuRenderPassLike,
  vp: Option.Option<ViewportRect>,
): void => {
  if (Option.isNone(vp)) {
    return;
  }
  const rect = vp.value;
  if (Predicate.isNotUndefined(pass.setViewport)) {
    pass.setViewport(rect.x, rect.y, rect.width, rect.height, NOTHING, WHOLE);
  }
  if (Predicate.isNotUndefined(pass.setScissorRect)) {
    pass.setScissorRect(
      Math.max(NOTHING, Math.trunc(rect.x)),
      Math.max(NOTHING, Math.trunc(rect.y)),
      Math.max(WHOLE, Math.trunc(rect.width)),
      Math.max(WHOLE, Math.trunc(rect.height)),
    );
  }
};

export const bindMeshVertexBuffers = (
  pass: WebGpuRenderPassLike,
  geomBufs: GeomBuffersRef,
  instanceBuf: Option.Option<WebGpuBufferLike>,
): void => {
  pass.setVertexBuffer(NOTHING, geomBufs.getVertexBuffer());
  for (let idx = 0; idx < geomBufs.extraBuffers.length; idx += STEP) {
    const extra = geomBufs.extraBuffers[idx];
    if (Predicate.isNotUndefined(extra)) {
      pass.setVertexBuffer(STEP + idx, extra.getBuffer());
    }
  }
  if (Option.isSome(instanceBuf)) {
    pass.setVertexBuffer(STEP + geomBufs.extraBuffers.length, instanceBuf.value);
  }
  pass.setIndexBuffer(geomBufs.getIndexBuffer(), "uint32");
};

const viewDimForUserKind = (
  kind: GpuUserTextureKind,
): NonNullable<WebGpuTextureViewDescriptor["dimension"]> => {
  if (kind === "cube" || kind === "cube-compare") {
    return "cube";
  }
  if (kind === "2d-array") {
    return "2d-array";
  }
  return "2d";
};

const resolveUserSampler = (
  tracker: WebGpuResourceTracker,
  spec: Readonly<{
    kind: GpuUserTextureKind;
    isDepthSampled: boolean;
    descOpt: Option.Option<TextureDescriptor>;
  }>,
): object => {
  if (spec.kind === "depth-compare" || spec.kind === "cube-compare") {
    return tracker.getSampler(Option.getOrUndefined(spec.descOpt));
  }
  if (spec.isDepthSampled) {
    return tracker.getBuiltinSampler("nearest");
  }
  if (Option.isSome(spec.descOpt)) {
    if (DEPTH_FORMATS.has(spec.descOpt.value.format)) {
      return tracker.getBuiltinSampler("nearest");
    }
    return tracker.getSampler(spec.descOpt.value);
  }
  return tracker.getSampler();
};

const needsUserSampler = (entry: CachedGpuPipeline["userTextures"][number]): boolean => {
  if (entry.kind === "storage") {
    return false;
  }
  if ("needsSampler" in entry && Predicate.isBoolean(entry.needsSampler)) {
    return entry.needsSampler;
  }
  return true;
};

const fallbackKindForItem = (
  kind: GpuUserTextureKind,
  isDepthSampled: boolean,
): GpuUserTextureKind => {
  if (isDepthSampled) {
    return "depth-compare";
  }
  return kind;
};

/** @hime5 effect-three.renderer.webgpu-draw.compare-kinds */
const COMPARE_KINDS = new Set<string>(["depth-compare", "cube-compare"]);

const userView = ({
  kind,
  isDepthSampled = false,
}: CachedGpuPipeline["userTextures"][number]): WebGpuTextureViewDescriptor => {
  const dimension = viewDimForUserKind(kind);
  if (isDepthSampled || COMPARE_KINDS.has(kind)) {
    return { dimension, aspect: "depth-only" };
  }
  return { dimension };
};

const buildUserTexEntries = (
  tracker: WebGpuResourceTracker,
  item: CachedGpuPipeline["userTextures"][number],
): readonly WebGpuBindEntry[] => {
  const isDepthSampled = item.isDepthSampled === true;
  const fallbackKind = fallbackKindForItem(item.kind, isDepthSampled);
  const resolved = resolveUserTextureTarget(tracker, item.getTexture(), fallbackKind);
  const view = resolved.texture.createView(userView(item));
  const texEntry: WebGpuBindEntry = {
    binding: item.binding,
    resource: { kind: "texture-view", view },
  };
  if (!needsUserSampler(item)) {
    return [texEntry];
  }
  const sampler = resolveUserSampler(tracker, {
    kind: item.kind,
    isDepthSampled,
    descOpt: resolved.descOpt,
  });
  return [texEntry, { binding: item.binding + STEP, resource: { kind: "sampler", sampler } }];
};

const collectUserGroupEntries = (
  tracker: WebGpuResourceTracker,
  pipe: UserBindingPipeline,
  keyPrefix: string,
): readonly WebGpuBindEntry[] => {
  const entries: WebGpuBindEntry[] = [];
  if (pipe.userUniforms.length > NO_ITEMS) {
    const packed = new Uint8Array(packUserUniformsBuffer(pipe.userUniforms));
    entries.push({
      binding: 0,
      resource: { kind: "buffer", buffer: tracker.writeUniform(keyPrefix, packed) },
    });
  }
  for (const item of pipe.userTextures) {
    entries.push(...buildUserTexEntries(tracker, item));
  }
  return entries;
};

export const bindUserGroupIfPresent = (
  host: GpuPassHelperHost,
  pass: WebGpuRenderPassLike,
  spec: Readonly<{ pipe: UserBindingPipeline; keyPrefix: string }>,
): void => {
  if (!spec.pipe.hasGroup1) {
    return;
  }
  const entries = collectUserGroupEntries(host.tracker, spec.pipe, spec.keyPrefix);
  const group = host.device.createBindGroup({
    layout: spec.pipe.pipeline.getBindGroupLayout(WHOLE),
    entries,
  });
  pass.setBindGroup(WHOLE, group);
};

export const invokeDrawHooks = (
  host: GpuPassHelperHost,
  material: MaterialDescriptor,
  spec: Readonly<{
    onObjectUpdates: CachedGpuPipeline["onObjectUpdates"];
    sourceObject: unknown;
  }>,
): MaterialDescriptor => {
  const frameId = host.state.getFrameId();
  for (const upd of spec.onObjectUpdates) {
    upd({ object: spec.sourceObject, frameId });
  }
  if (Option.isSome(material.hooks.onBeforeDraw)) {
    material.hooks.onBeforeDraw.value({ frameId, object: spec.sourceObject });
  }
  return material;
};

const lookupEntries = (
  { tracker }: GpuPassHelperHost,
  spec: Readonly<{
    pipe: CachedGpuPipeline;
    environment: EnvironmentUniforms;
    lights: PackedLights;
  }>,
): readonly WebGpuBindEntry[] => {
  const entries: WebGpuBindEntry[] = [];
  if (spec.pipe.hasDfgBinding) {
    entries.push(...dfgLutEntries(tracker));
  }
  if (spec.pipe.hasEnvironmentBinding) {
    entries.push(...environmentEntries(tracker, spec.environment));
  }
  if (spec.pipe.hasAreaBinding) {
    entries.push(...areaTableEntries(tracker, spec.lights));
  }
  return entries;
};

export const buildGroup0Entries = (
  host: GpuPassHelperHost,
  spec: Readonly<{
    pipe: CachedGpuPipeline;
    drawBuf: WebGpuBufferLike;
    matBuf: WebGpuBufferLike;
    lightBuf: WebGpuBufferLike;
    albedoTex: WebGpuTextureLike;
    albedoSampler: object;
    environment: EnvironmentUniforms;
    lights: PackedLights;
  }>,
): readonly WebGpuBindEntry[] => {
  const entries: WebGpuBindEntry[] = [];
  if (spec.pipe.hasDrawBinding) {
    entries.push({ binding: 0, resource: { kind: "buffer", buffer: spec.drawBuf } });
  }
  entries.push(
    { binding: 1, resource: { kind: "buffer", buffer: spec.matBuf } },
    { binding: 2, resource: { kind: "buffer", buffer: spec.lightBuf } },
    {
      binding: 3,
      resource: { kind: "texture-view", view: spec.albedoTex.createView({ dimension: "2d" }) },
    },
    { binding: 4, resource: { kind: "sampler", sampler: spec.albedoSampler } },
    ...lookupEntries(host, spec),
  );
  return entries;
};

const resolveAlbedoTex = (
  host: GpuPassHelperHost,
  input: SceneRenderInput,
  materialId: string,
): Readonly<{ texture: WebGpuTextureLike; sampler: object; hasAlbedoMap: number }> => {
  const texOpt = resolveAlbedoTexture(input.textures, materialId);
  if (Option.isSome(texOpt)) {
    return {
      texture: host.tracker.getTexture(texOpt.value),
      sampler: host.tracker.getSampler(texOpt.value),
      hasAlbedoMap: 1,
    };
  }
  return {
    texture: host.tracker.getWhiteTexture(),
    sampler: host.tracker.getSampler(),
    hasAlbedoMap: 0,
  };
};

const packMainMatBuf = (
  host: GpuPassHelperHost,
  draw: SceneDrawEncodeSpec,
  hasAlbedoMap: number,
): WebGpuBufferLike =>
  host.tracker.writeUniform(
    `mat:${String(draw.slot)}`,
    packMaterialUniforms({
      material: draw.item.material,
      camera: draw.camera,
      lights: draw.lights,
      exposure: host.state.getToneMappingExposure(),
      hasAlbedoMap,
      width: draw.size.width,
      height: draw.size.height,
      environment: draw.environment,
    }),
  );

export const bindMainDrawGroups = (
  host: GpuPassHelperHost,
  pass: WebGpuRenderPassLike,
  spec: Readonly<{ pipe: CachedGpuPipeline; draw: SceneDrawEncodeSpec }>,
): void => {
  const albedo = resolveAlbedoTex(host, spec.draw.input, spec.draw.item.material.id);
  const drawBuf = host.tracker.writeUniform(
    `draw:${String(spec.draw.slot)}`,
    packSurfaceDraw({ ...spec.draw, screen: measureScreen(host.state, spec.draw.size) }),
  );
  const matBuf = packMainMatBuf(host, spec.draw, albedo.hasAlbedoMap);
  pass.setPipeline(spec.pipe.pipeline);
  applyGpuRasterValues(pass, spec.draw.item.material);
  if (spec.pipe.hasGroup0) {
    const entries = buildGroup0Entries(host, {
      pipe: spec.pipe,
      drawBuf,
      matBuf,
      lightBuf: spec.draw.lightBuf,
      albedoTex: albedo.texture,
      albedoSampler: albedo.sampler,
      environment: spec.draw.environment,
      lights: spec.draw.lights,
    });
    const bg0 = host.device.createBindGroup({
      layout: spec.pipe.pipeline.getBindGroupLayout(NOTHING),
      entries,
    });
    pass.setBindGroup(NOTHING, bg0);
  }
  bindUserGroupIfPresent(host, pass, {
    pipe: spec.pipe,
    keyPrefix: `user:${String(spec.draw.slot)}`,
  });
};

export const buildColorAttachmentViews = (
  textures: readonly WebGpuTextureLike[],
  clearColor: readonly [number, number, number, number],
): readonly Readonly<{ view: object; clearColor: readonly [number, number, number, number] }>[] => {
  const out: Readonly<{ view: object; clearColor: readonly [number, number, number, number] }>[] =
    [];
  for (const tex of textures) {
    out.push({ view: tex.createView({ dimension: "2d" }), clearColor });
  }
  return out;
};
