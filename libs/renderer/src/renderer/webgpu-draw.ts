import { FIVE, FOUR, ONE, SIX, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { mat4Identity } from "@effect-three/math/math";
import { Number as EffNumber, Option, Predicate } from "effect";

import type {
  CameraState,
  Mat4,
  MaterialDescriptor,
  RenderTargetHandle,
  TextureDescriptor,
  TextureInput,
  ViewportRect,
} from "#/types.ts";

import {
  normalizeTextureInput,
  resolveAlbedoTexture,
  resolveDrawIndexRangeCount,
  resolvePrimitiveDivisor,
} from "./backend-shared.ts";
import type { PackedLights, RendererRuntimeState, SceneDrawItem } from "./backend-shared.ts";
import { packUserUniformsBuffer } from "./material-shader-chunks.ts";
import type {
  SceneRenderInput,
  WebGpuBindEntry,
  WebGpuBufferLike,
  WebGpuDeviceLike,
  WebGpuPipelineLike,
  WebGpuRenderPassLike,
  WebGpuTextureFormat,
  WebGpuTextureLike,
  WebGpuTextureViewDescriptor,
} from "./scene-types.ts";
import { isDepthTextureFormat } from "./texture-formats.ts";
import { packDrawUniforms, packMaterialUniforms } from "./webgpu-pack.ts";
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

/** @hime5 effect-three.renderer.webgpu-draw.active-shadow */
export interface ActiveGpuShadowInfo {
  readonly lightShadowMatrix: Mat4;
  readonly depthTexture: WebGpuTextureLike;
  readonly depthDescriptor: Option.Option<TextureDescriptor>;
  readonly bias: number;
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
  readonly size: Readonly<{ width: number; height: number }>;
  readonly shadowOpt: Option.Option<ActiveGpuShadowInfo>;
}

type GeomBuffersRef = ReturnType<WebGpuResourceTracker["getGeometryBuffers"]>;

const emitMultiGpuSlices = (
  pass: WebGpuRenderPassLike,
  item: SceneDrawItem,
  spec: Readonly<{ div: number; totalIndices: number }>,
): number => {
  let prims = ZERO;
  for (const slice of item.multiRanges ?? []) {
    const cnt = EffNumber.clamp(spec.totalIndices - slice.start, {
      minimum: ZERO,
      maximum: slice.count,
    });
    pass.drawIndexed(cnt, slice.instanceCount, slice.start, ZERO, ZERO);
    prims += Math.floor(cnt / spec.div) * slice.instanceCount;
  }
  return prims;
};

export const emitGpuIndexedOrMultiDraw = (
  pass: WebGpuRenderPassLike,
  item: SceneDrawItem,
  totalIndices: number,
): number => {
  const div = resolvePrimitiveDivisor(item.topology);
  if (Predicate.isNotUndefined(item.multiRanges) && item.multiRanges.length > ZERO) {
    return emitMultiGpuSlices(pass, item, { div, totalIndices });
  }
  const count = resolveDrawIndexRangeCount(item, totalIndices);
  pass.drawIndexed(count, item.instanceCount, item.indexStart, ZERO, ZERO);
  return Math.floor(count / div) * item.instanceCount;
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
    pass.setViewport(rect.x, rect.y, rect.width, rect.height, ZERO, ONE);
  }
  if (Predicate.isNotUndefined(pass.setScissorRect)) {
    pass.setScissorRect(
      Math.max(ZERO, Math.trunc(rect.x)),
      Math.max(ZERO, Math.trunc(rect.y)),
      Math.max(ONE, Math.trunc(rect.width)),
      Math.max(ONE, Math.trunc(rect.height)),
    );
  }
};

export const bindMeshVertexBuffers = (
  pass: WebGpuRenderPassLike,
  geomBufs: GeomBuffersRef,
  instanceBuf: Option.Option<WebGpuBufferLike>,
): void => {
  pass.setVertexBuffer(ZERO, geomBufs.getVertexBuffer());
  for (let idx = ZERO; idx < geomBufs.extraBuffers.length; idx += ONE) {
    const extra = geomBufs.extraBuffers[idx];
    if (Predicate.isNotUndefined(extra)) {
      pass.setVertexBuffer(ONE + idx, extra.getBuffer());
    }
  }
  if (Option.isSome(instanceBuf)) {
    pass.setVertexBuffer(ONE + geomBufs.extraBuffers.length, instanceBuf.value);
  }
  pass.setIndexBuffer(geomBufs.getIndexBuffer(), "uint32");
};

const isRenderTargetHandleLike = (val: unknown): val is RenderTargetHandle =>
  Predicate.isObject(val) && "attachments" in val && "texture" in val && "setSize" in val;

const isTextureHandleProp = (val: Readonly<Record<string, unknown>>): boolean =>
  "toDescriptor" in val && Predicate.isFunction(val["toDescriptor"]);

const isTextureDescProps = (val: Readonly<Record<string, unknown>>): boolean =>
  "id" in val && "kind" in val && "format" in val && "width" in val && "height" in val;

const isTextureInputLike = (val: unknown): val is TextureInput =>
  Predicate.isObject(val) && (isTextureHandleProp(val) || isTextureDescProps(val));

const unwrapCubeRt = (val: unknown): unknown => {
  if (Predicate.isObject(val) && "size" in val && "texture" in val && !("attachments" in val)) {
    return val["texture"];
  }
  return val;
};

const resolveUserTextureTarget = (
  tracker: WebGpuResourceTracker,
  raw: unknown,
  kind: GpuUserTextureKind,
): Readonly<{ texture: WebGpuTextureLike; descOpt: Option.Option<TextureDescriptor> }> => {
  const unwrapped = unwrapCubeRt(raw);
  if (isRenderTargetHandleLike(unwrapped)) {
    const first = tracker.ensureRenderTarget(unwrapped).colorTextures[ZERO];
    if (Predicate.isNotUndefined(first)) {
      return { texture: first, descOpt: Option.some(unwrapped.texture) };
    }
  }
  if (isTextureInputLike(unwrapped)) {
    return {
      texture: tracker.getTexture(unwrapped),
      descOpt: Option.some(normalizeTextureInput(unwrapped)),
    };
  }
  return { texture: tracker.getFallbackTexture(kind), descOpt: Option.none() };
};

const viewDimForUserKind = (
  kind: GpuUserTextureKind,
): NonNullable<WebGpuTextureViewDescriptor["dimension"]> => {
  if (kind === "cube") {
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
  if (spec.kind === "depth-compare") {
    return tracker.getBuiltinSampler("shadow");
  }
  if (spec.isDepthSampled) {
    return tracker.getBuiltinSampler("nearest");
  }
  if (Option.isSome(spec.descOpt)) {
    if (
      isDepthTextureFormat(spec.descOpt.value.format) ||
      spec.descOpt.value.minFilter === "nearest"
    ) {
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

const buildUserTexEntries = (
  tracker: WebGpuResourceTracker,
  item: CachedGpuPipeline["userTextures"][number],
): readonly WebGpuBindEntry[] => {
  const isDepthSampled = item.isDepthSampled === true;
  const fallbackKind = fallbackKindForItem(item.kind, isDepthSampled);
  const resolved = resolveUserTextureTarget(tracker, item.getTexture(), fallbackKind);
  const view = resolved.texture.createView({ dimension: viewDimForUserKind(item.kind) });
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
  return [texEntry, { binding: item.binding + ONE, resource: { kind: "sampler", sampler } }];
};

const collectUserGroupEntries = (
  tracker: WebGpuResourceTracker,
  pipe: UserBindingPipeline,
  keyPrefix: string,
): readonly WebGpuBindEntry[] => {
  const entries: WebGpuBindEntry[] = [];
  if (pipe.userUniforms.length > ZERO) {
    const packed = new Uint8Array(packUserUniformsBuffer(pipe.userUniforms));
    entries.push({
      binding: ZERO,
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
    layout: spec.pipe.pipeline.getBindGroupLayout(ONE),
    entries,
  });
  pass.setBindGroup(ONE, group);
};

export const invokeDrawHooks = (
  host: GpuPassHelperHost,
  material: MaterialDescriptor,
  spec: Readonly<{
    onObjectUpdates: CachedGpuPipeline["onObjectUpdates"];
    sourceObject: unknown;
  }>,
): void => {
  const frameId = host.state.getFrameId();
  for (const upd of spec.onObjectUpdates) {
    upd({ object: spec.sourceObject, frameId });
  }
  if (Option.isSome(material.hooks.onBeforeDraw)) {
    material.hooks.onBeforeDraw.value({ frameId, object: spec.sourceObject });
  }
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
    shadowOpt: Option.Option<ActiveGpuShadowInfo>;
  }>,
): readonly WebGpuBindEntry[] => {
  const entries: WebGpuBindEntry[] = [];
  if (spec.pipe.hasDrawBinding) {
    entries.push({ binding: ZERO, resource: { kind: "buffer", buffer: spec.drawBuf } });
  }
  entries.push(
    { binding: ONE, resource: { kind: "buffer", buffer: spec.matBuf } },
    { binding: TWO, resource: { kind: "buffer", buffer: spec.lightBuf } },
    {
      binding: THREE,
      resource: { kind: "texture-view", view: spec.albedoTex.createView({ dimension: "2d" }) },
    },
    { binding: FOUR, resource: { kind: "sampler", sampler: spec.albedoSampler } },
  );
  if (spec.pipe.hasShadowBinding && Option.isSome(spec.shadowOpt)) {
    const { depthTexture } = spec.shadowOpt.value;
    entries.push(
      {
        binding: FIVE,
        resource: { kind: "texture-view", view: depthTexture.createView({ dimension: "2d" }) },
      },
      {
        binding: SIX,
        resource: { kind: "sampler", sampler: host.tracker.getBuiltinSampler("shadow") },
      },
    );
  }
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
      hasAlbedoMap: ONE,
    };
  }
  return {
    texture: host.tracker.getWhiteTexture(),
    sampler: host.tracker.getSampler(),
    hasAlbedoMap: ZERO,
  };
};

const packMainMatBuf = (
  host: GpuPassHelperHost,
  draw: SceneDrawEncodeSpec,
  hasAlbedoMap: number,
): WebGpuBufferLike => {
  const shadow = Option.match(draw.shadowOpt, {
    onNone: () => ({ hasShadowMap: ZERO, shadowBias: ZERO, lightShadowMatrix: mat4Identity() }),
    onSome: (val) => ({
      hasShadowMap: ONE,
      shadowBias: val.bias,
      lightShadowMatrix: val.lightShadowMatrix,
    }),
  });
  return host.tracker.writeUniform(
    `mat:${String(draw.slot)}`,
    packMaterialUniforms({
      material: draw.item.material,
      camera: draw.camera,
      lights: draw.lights,
      exposure: host.state.getToneMappingExposure(),
      hasAlbedoMap,
      width: draw.size.width,
      height: draw.size.height,
      ...shadow,
    }),
  );
};

export const bindMainDrawGroups = (
  host: GpuPassHelperHost,
  pass: WebGpuRenderPassLike,
  spec: Readonly<{ pipe: CachedGpuPipeline; draw: SceneDrawEncodeSpec }>,
): void => {
  const albedo = resolveAlbedoTex(host, spec.draw.input, spec.draw.item.material.id);
  const drawBuf = host.tracker.writeUniform(
    `draw:${String(spec.draw.slot)}`,
    packDrawUniforms(spec.draw.item.modelMatrix, spec.draw.viewProj, spec.draw.camera),
  );
  const matBuf = packMainMatBuf(host, spec.draw, albedo.hasAlbedoMap);
  pass.setPipeline(spec.pipe.pipeline);
  if (spec.pipe.hasGroup0) {
    const entries = buildGroup0Entries(host, {
      pipe: spec.pipe,
      drawBuf,
      matBuf,
      lightBuf: spec.draw.lightBuf,
      albedoTex: albedo.texture,
      albedoSampler: albedo.sampler,
      shadowOpt: spec.draw.shadowOpt,
    });
    const bg0 = host.device.createBindGroup({
      layout: spec.pipe.pipeline.getBindGroupLayout(ZERO),
      entries,
    });
    pass.setBindGroup(ZERO, bg0);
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
