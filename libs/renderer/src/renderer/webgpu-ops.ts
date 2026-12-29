import { FOUR, ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { Array as EffArray, Effect, Number as EffNumber, Option, Predicate } from "effect";

import type {
  BufferAttribute,
  TextureDescriptor,
  TextureFormat,
  TextureInput,
  TextureKind,
} from "#/types.ts";

import { clampPixelRegion, normalizeTextureInput } from "./backend-shared.ts";
import { computePassToDispatch } from "./canvas-targets.ts";
import type { PrewarmController } from "./prewarm.ts";
import { combineFlags } from "./scene-types.ts";
import type {
  ComputeBindingEntry,
  ComputeDispatchInput,
  ComputePassHandle,
  PixelReadRegion,
  WebGpuBindEntry,
  WebGpuBufferLike,
  WebGpuComputePassLike,
  WebGpuDeviceLike,
  WebGpuPipelineLike,
  WebGpuTextureLike,
  WebGpuTextureViewDescriptor,
} from "./scene-types.ts";
import { bytesPerPixelForFormat } from "./texture-formats.ts";
import type { AttrUpdateRange } from "./vertex-layout.ts";
import {
  GPU_BUF_COPY_DST,
  GPU_BUF_MAP_READ,
  GPU_MAP_MODE_READ,
  alignBufferSize,
  alignBytesPerRow,
} from "./webgpu-pack.ts";

const writeAlignedByteSpan = (
  device: WebGpuDeviceLike,
  buffer: WebGpuBufferLike,
  spec: Readonly<{
    view: ArrayBufferView;
    alignedOff: number;
    copyLen: number;
    alignedLen: number;
  }>,
): void => {
  if (spec.alignedOff + spec.alignedLen <= spec.view.byteLength) {
    device.queue.writeBuffer(
      buffer,
      spec.alignedOff,
      spec.view.buffer,
      spec.view.byteOffset + spec.alignedOff,
      spec.alignedLen,
    );
    return;
  }
  const staging = new Uint8Array(spec.alignedLen);
  staging.set(
    new Uint8Array(spec.view.buffer, spec.view.byteOffset + spec.alignedOff, spec.copyLen),
  );
  device.queue.writeBuffer(buffer, spec.alignedOff, staging.buffer, ZERO, spec.alignedLen);
};

export const uploadSingleGpuRange = (
  device: WebGpuDeviceLike,
  buffer: WebGpuBufferLike,
  spec: Readonly<{ view: ArrayBufferView; elemBytes: number; range: AttrUpdateRange }>,
): void => {
  const rawOff = Math.max(ZERO, Math.trunc(spec.range.start) * spec.elemBytes);
  const avail = Math.max(ZERO, spec.view.byteLength - rawOff);
  const rawLen = EffNumber.clamp(Math.trunc(spec.range.count) * spec.elemBytes, {
    minimum: ZERO,
    maximum: avail,
  });
  if (rawLen <= ZERO) {
    return;
  }
  const alignedOff = Math.floor(rawOff / FOUR) * FOUR;
  const copyLen = Math.min(spec.view.byteLength, rawOff + rawLen) - alignedOff;
  writeAlignedByteSpan(device, buffer, {
    view: spec.view,
    alignedOff,
    copyLen,
    alignedLen: alignBufferSize(copyLen),
  });
};

export const readOptionalAttrVersion = (attr?: BufferAttribute): number => {
  if (Predicate.isNotUndefined(attr) && "version" in attr && Predicate.isNumber(attr.version)) {
    return attr.version;
  }
  return ZERO;
};

const isRangeObj = (item: unknown): item is AttrUpdateRange =>
  Predicate.isObject(item) &&
  Predicate.isNumber(item["start"]) &&
  Predicate.isNumber(item["count"]);

export const readOptionalUpdateRanges = (attr?: BufferAttribute): readonly AttrUpdateRange[] => {
  if (
    Predicate.isUndefined(attr) ||
    !("updateRanges" in attr) ||
    !EffArray.isArray(attr.updateRanges)
  ) {
    return [];
  }
  const out: AttrUpdateRange[] = [];
  for (const item of attr.updateRanges) {
    if (isRangeObj(item)) {
      out.push({ start: item.start, count: item.count });
    }
  }
  return out;
};

/** @hime5 effect-three.renderer.webgpu-ops.pipe-store */
export interface ComputePipelineStore {
  readonly get: (key: string) => WebGpuPipelineLike | undefined;
  readonly set: (key: string, pipeline: WebGpuPipelineLike) => void;
}

/** @hime5 effect-three.renderer.webgpu-ops.compute-context */
export interface ComputeExecutionContext {
  readonly device: WebGpuDeviceLike;
  readonly pipelineCache: ComputePipelineStore;
  readonly resolveTexture?: (input: TextureInput) => WebGpuTextureLike;
  readonly prewarm?: PrewarmController;
}

/** @hime5 effect-three.renderer.webgpu-ops.tracked-tex */
export interface TrackedGpuTex {
  readonly texture: WebGpuTextureLike;
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly format: TextureFormat;
  readonly kind: TextureKind;
  readonly mipLevelCount: number;
  readonly getVersion: () => number;
  readonly setVersion: (ver: number) => void;
  readonly isDestroyed: () => boolean;
  readonly markDestroyed: () => void;
}

export const makeTrackedGpuTex = (
  meta: Readonly<{
    texture: WebGpuTextureLike;
    width: number;
    height: number;
    depth: number;
    mipLevelCount: number;
  }>,
  desc: TextureDescriptor,
  initVer: number,
): TrackedGpuTex => {
  let ver = initVer;
  let destroyed = false;
  return {
    ...meta,
    id: desc.id,
    format: desc.format,
    kind: desc.kind,
    getVersion: (): number => ver,
    setVersion: (next): void => {
      ver = next;
    },
    isDestroyed: (): boolean => destroyed,
    markDestroyed: (): void => {
      destroyed = true;
    },
  };
};

export const needsGpuTexRecreate = (
  entry: TrackedGpuTex,
  desc: TextureDescriptor,
  spec: Readonly<{ depth: number; desiredMips: number }>,
): boolean =>
  entry.width !== Math.max(ONE, Math.trunc(desc.width)) ||
  entry.height !== Math.max(ONE, Math.trunc(desc.height)) ||
  entry.depth !== spec.depth ||
  entry.format !== desc.format ||
  entry.kind !== desc.kind ||
  entry.mipLevelCount < spec.desiredMips;

export const gpuViewDimensionForKind = (
  kind: TextureKind,
): NonNullable<WebGpuTextureViewDescriptor["dimension"]> => {
  if (kind === "cube") {
    return "cube";
  }
  if (kind === "array") {
    return "2d-array";
  }
  if (kind === "3d") {
    return "3d";
  }
  return "2d";
};

const isGpuTextureLike = (tex: WebGpuTextureLike | TextureInput): tex is WebGpuTextureLike =>
  "createView" in tex && Predicate.isFunction(tex.createView);

const resolveTextureView = (
  entry: Extract<ComputeBindingEntry, { readonly kind: "storage-texture" | "sampled-texture" }>,
  resolveTex?: (input: TextureInput) => WebGpuTextureLike,
): Option.Option<object> => {
  if (Predicate.isNotUndefined(entry.view)) {
    return Option.some(entry.view);
  }
  if (isGpuTextureLike(entry.texture)) {
    return Option.some(entry.texture.createView({ dimension: "2d" }));
  }
  if (Predicate.isNotUndefined(resolveTex)) {
    const desc = normalizeTextureInput(entry.texture);
    return Option.some(
      resolveTex(entry.texture).createView({ dimension: gpuViewDimensionForKind(desc.kind) }),
    );
  }
  return Option.none();
};

const buildComputeBinding = (
  item: ComputeBindingEntry,
  resolveTex?: (input: TextureInput) => WebGpuTextureLike,
): Option.Option<WebGpuBindEntry> => {
  if (item.kind === "sampler") {
    return Option.some({
      binding: item.binding,
      resource: { kind: "sampler", sampler: item.sampler },
    });
  }
  if (item.kind === "storage-texture" || item.kind === "sampled-texture") {
    return resolveTextureView(item, resolveTex).pipe(
      Option.map((view) => ({
        binding: item.binding,
        resource: { kind: "texture-view" as const, view },
      })),
    );
  }
  if (!("buffer" in item)) {
    return Option.none();
  }
  if (Predicate.isNotUndefined(item.size)) {
    return Option.some({
      binding: item.binding,
      resource: {
        kind: "buffer",
        buffer: item.buffer,
        offset: item.offset ?? ZERO,
        size: item.size,
      },
    });
  }
  return Option.some({
    binding: item.binding,
    resource: { kind: "buffer", buffer: item.buffer, offset: item.offset ?? ZERO },
  });
};

const toComputeBindEntries = (
  bindings: readonly ComputeBindingEntry[],
  resolveTex?: (input: TextureInput) => WebGpuTextureLike,
): readonly WebGpuBindEntry[] => {
  const entries: WebGpuBindEntry[] = [];
  for (const item of bindings) {
    const built = buildComputeBinding(item, resolveTex);
    if (Option.isSome(built)) {
      entries.push(built.value);
    }
  }
  return entries;
};

const bindComputeGroupIfPresent = (
  ctx: ComputeExecutionContext,
  pass: WebGpuComputePassLike,
  spec: Readonly<{ pipeline: WebGpuPipelineLike; bindings: readonly ComputeBindingEntry[] }>,
): void => {
  if (spec.bindings.length > ZERO) {
    const bindGroup = ctx.device.createBindGroup({
      layout: spec.pipeline.getBindGroupLayout(ZERO),
      entries: toComputeBindEntries(spec.bindings, ctx.resolveTexture),
    });
    pass.setBindGroup(ZERO, bindGroup);
  }
};

const startAsyncComputeTask = (
  compileAsync: NonNullable<WebGpuDeviceLike["createComputePipelineAsync"]>,
  spec: Readonly<{ key: string; mod: object; entryPoint: string }>,
  cache: ComputePipelineStore,
): Effect.Effect<void> => {
  const inFlight = compileAsync({ module: spec.mod, entryPoint: spec.entryPoint });
  return Effect.promise(() => inFlight).pipe(
    Effect.tap((pipe) =>
      Effect.sync(() => {
        cache.set(spec.key, pipe);
      }),
    ),
    Effect.asVoid,
  );
};

const tryScheduleAsyncCompute = (
  ctx: ComputeExecutionContext,
  spec: Readonly<{ key: string; mod: object; entryPoint: string }>,
): boolean => {
  const compileAsync = ctx.device.createComputePipelineAsync;
  if (
    Predicate.isUndefined(ctx.prewarm) ||
    !ctx.prewarm.isPrewarming() ||
    Predicate.isUndefined(compileAsync)
  ) {
    return false;
  }
  if (!ctx.prewarm.isPending(spec.key)) {
    ctx.prewarm.registerPending(
      spec.key,
      startAsyncComputeTask(compileAsync, spec, ctx.pipelineCache),
    );
  }
  return true;
};

const acquireComputePipeline = (
  ctx: ComputeExecutionContext,
  wgsl: string,
  entryPoint: string,
): Option.Option<WebGpuPipelineLike> => {
  const key = `${entryPoint}:${wgsl}`;
  const cached = ctx.pipelineCache.get(key);
  if (Predicate.isNotUndefined(cached)) {
    return Option.some(cached);
  }
  const mod = ctx.device.createShaderModule({ code: wgsl });
  if (tryScheduleAsyncCompute(ctx, { key, mod, entryPoint })) {
    return Option.none();
  }
  const pipe = ctx.device.createComputePipeline({ module: mod, entryPoint });
  ctx.pipelineCache.set(key, pipe);
  return Option.some(pipe);
};

const dispatchOnEncoder = (
  ctx: ComputeExecutionContext,
  encoder: ReturnType<WebGpuDeviceLike["createCommandEncoder"]>,
  spec: Readonly<{
    pipeline: WebGpuPipelineLike;
    bindings: readonly ComputeBindingEntry[];
    workgroups: readonly [number, number, number];
  }>,
): void => {
  const pass = encoder.beginComputePass();
  pass.setPipeline(spec.pipeline);
  bindComputeGroupIfPresent(ctx, pass, { pipeline: spec.pipeline, bindings: spec.bindings });
  pass.dispatchWorkgroups(spec.workgroups[ZERO], spec.workgroups[ONE], spec.workgroups[TWO]);
  pass.end();
};

const encodeSingleComputeItem = (
  ctx: ComputeExecutionContext,
  encoder: ReturnType<WebGpuDeviceLike["createCommandEncoder"]>,
  raw: ComputeDispatchInput | ComputePassHandle,
): boolean => {
  const item = computePassToDispatch(raw);
  if (item.disposed) {
    return false;
  }
  const pipeOpt = acquireComputePipeline(ctx, item.wgsl, item.entryPoint);
  if (Option.isNone(pipeOpt)) {
    return false;
  }
  dispatchOnEncoder(ctx, encoder, {
    pipeline: pipeOpt.value,
    bindings: item.bindings,
    workgroups: item.workgroups,
  });
  return true;
};

export const executeComputeBatch = (
  ctx: ComputeExecutionContext,
  passes: readonly (ComputeDispatchInput | ComputePassHandle)[],
): void => {
  if (passes.length === ZERO) {
    return;
  }
  const encoder = ctx.device.createCommandEncoder();
  let encodedAny = false;
  for (const raw of passes) {
    if (encodeSingleComputeItem(ctx, encoder, raw)) {
      encodedAny = true;
    }
  }
  if (encodedAny) {
    ctx.device.queue.submit([encoder.finish()]);
  }
};

export const executeComputePass = (
  ctx: ComputeExecutionContext,
  input: ComputeDispatchInput,
): void => {
  executeComputeBatch(ctx, [input]);
};

const resolveReadbackBpp = (format?: TextureFormat): number => {
  if (Predicate.isUndefined(format)) {
    return FOUR;
  }
  return bytesPerPixelForFormat(format);
};

const unpackPaddedRows = (
  mapped: Uint8Array,
  dims: Readonly<{ width: number; height: number; bytesPerRow: number; bytesPerPixel: number }>,
): Uint8Array => {
  const rowBytes = dims.width * dims.bytesPerPixel;
  const out = new Uint8Array(rowBytes * dims.height);
  for (let row = ZERO; row < dims.height; row += ONE) {
    const srcOff = row * dims.bytesPerRow;
    out.set(mapped.subarray(srcOff, srcOff + rowBytes), row * rowBytes);
  }
  return out;
};

const copyColorToStaging = (
  device: WebGpuDeviceLike,
  texture: WebGpuTextureLike,
  spec: Readonly<{
    staging: WebGpuBufferLike;
    x: number;
    y: number;
    width: number;
    height: number;
    bytesPerRow: number;
  }>,
): void => {
  const encoder = device.createCommandEncoder();
  encoder.copyTextureToBuffer(
    { texture, origin: [spec.x, spec.y, ZERO] },
    { buffer: spec.staging, bytesPerRow: spec.bytesPerRow, rowsPerImage: spec.height },
    { width: spec.width, height: spec.height, depthOrArrayLayers: ONE },
  );
  device.queue.submit([encoder.finish()]);
};

const acquireReadbackStaging = (
  device: WebGpuDeviceLike,
  byteLength: number,
): Effect.Effect<WebGpuBufferLike> =>
  Effect.sync(() =>
    device.createBuffer({
      size: byteLength,
      usage: combineFlags([GPU_BUF_MAP_READ, GPU_BUF_COPY_DST]),
    }),
  );

export const readGpuTexturePixels = (
  spec: Readonly<{
    device: WebGpuDeviceLike;
    texture: WebGpuTextureLike;
    width: number;
    height: number;
    format?: TextureFormat;
  }>,
  region?: PixelReadRegion,
): Effect.Effect<Uint8Array> =>
  Effect.scoped(
    Effect.gen(function* readBack() {
      const clamped = clampPixelRegion(spec.width, spec.height, region);
      const bytesPerPixel = resolveReadbackBpp(spec.format);
      const bytesPerRow = alignBytesPerRow(clamped.width, bytesPerPixel);
      const staging = yield* Effect.acquireRelease(
        acquireReadbackStaging(spec.device, bytesPerRow * clamped.height),
        (buf) =>
          Effect.sync(() => {
            buf.destroy();
          }),
      );
      copyColorToStaging(spec.device, spec.texture, { ...clamped, staging, bytesPerRow });
      yield* Effect.promise(() => staging.mapAsync(GPU_MAP_MODE_READ));
      const out = unpackPaddedRows(new Uint8Array(staging.getMappedRange()), {
        width: clamped.width,
        height: clamped.height,
        bytesPerRow,
        bytesPerPixel,
      });
      staging.unmap();
      return out;
    }),
  );
