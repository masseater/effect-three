import { FIVE, FOUR, ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { Effect, Function as EffFunction, Option, Predicate } from "effect";

import type { DeviceLostInfo } from "#/types.ts";

import type {
  WebGpuBindEntry,
  WebGpuBufferLike,
  WebGpuComputePassLike,
  WebGpuPipelineLike,
  WebGpuQueueLike,
  WebGpuRenderPassLike,
  WebGpuRenderPassSpec,
  WebGpuRenderPipelineSpec,
  WebGpuTextureLike,
  WebGpuTextureViewDescriptor,
} from "./scene-types.ts";
import { hasStencilAspect } from "./webgpu-stencil.ts";

/** @hime5 effect-three.renderer.webgpu-bridge.tables */
export interface NativeHandleTables {
  readonly modules: WeakMap<object, GPUShaderModule>;
  readonly buffers: WeakMap<WebGpuBufferLike, GPUBuffer>;
  readonly textures: WeakMap<WebGpuTextureLike, GPUTexture>;
  readonly views: WeakMap<object, GPUTextureView>;
  readonly stencilViews: WeakSet<object>;
  readonly samplers: WeakMap<object, GPUSampler>;
  readonly layouts: WeakMap<object, GPUBindGroupLayout>;
  readonly renderPipelines: WeakMap<WebGpuPipelineLike, GPURenderPipeline>;
  readonly computePipelines: WeakMap<WebGpuPipelineLike, GPUComputePipeline>;
  readonly bindGroups: WeakMap<object, GPUBindGroup>;
  readonly cmdBuffers: WeakMap<object, GPUCommandBuffer>;
}

export const makeTables = (): NativeHandleTables => ({
  modules: new WeakMap(),
  buffers: new WeakMap(),
  textures: new WeakMap(),
  views: new WeakMap(),
  stencilViews: new WeakSet(),
  samplers: new WeakMap(),
  layouts: new WeakMap(),
  renderPipelines: new WeakMap(),
  computePipelines: new WeakMap(),
  bindGroups: new WeakMap(),
  cmdBuffers: new WeakMap(),
});

const isDepthOnly = (descriptor?: WebGpuTextureViewDescriptor): boolean =>
  Predicate.isNotUndefined(descriptor) && descriptor.aspect === "depth-only";

export const wrapTexture = (tex: GPUTexture, tables: NativeHandleTables): WebGpuTextureLike => {
  const handle: WebGpuTextureLike = {
    createView: (descriptor): object => {
      const view = tex.createView(descriptor);
      tables.views.set(view, view);
      if (hasStencilAspect(tex.format) && !isDepthOnly(descriptor)) {
        tables.stencilViews.add(view);
      }
      return view;
    },
    destroy: (): void => {
      tex.destroy();
    },
  };
  tables.textures.set(handle, tex);
  return handle;
};

export const wrapPipeline = (
  nativePipe: GPURenderPipeline | GPUComputePipeline,
  tables: NativeHandleTables,
): WebGpuPipelineLike => ({
  getBindGroupLayout: (index): object => {
    const layout = nativePipe.getBindGroupLayout(index);
    tables.layouts.set(layout, layout);
    return layout;
  },
});

const isNativeGpuBuffer = (buf: GPUBuffer | WebGpuBufferLike): buf is GPUBuffer =>
  "size" in buf && "usage" in buf && "mapState" in buf;

const resolveNativeBuffer = (
  buffer: GPUBuffer | WebGpuBufferLike,
  tables: NativeHandleTables,
): Option.Option<GPUBuffer> => {
  const tracked = tables.buffers.get(buffer);
  if (Predicate.isNotUndefined(tracked)) {
    return Option.some(tracked);
  }
  if (isNativeGpuBuffer(buffer)) {
    return Option.some(buffer);
  }
  return Option.none();
};

const toNativeBufferBinding = (
  resource: Readonly<{ buffer: GPUBuffer | WebGpuBufferLike; offset?: number; size?: number }>,
  tables: NativeHandleTables,
): Option.Option<GPUBindingResource> => {
  const bufOpt = resolveNativeBuffer(resource.buffer, tables);
  if (Option.isNone(bufOpt)) {
    return Option.none();
  }
  if (Predicate.isNotUndefined(resource.size)) {
    return Option.some({
      buffer: bufOpt.value,
      offset: resource.offset ?? ZERO,
      size: resource.size,
    });
  }
  return Option.some({ buffer: bufOpt.value, offset: resource.offset ?? ZERO });
};

const toNativeBindResource = (
  entry: WebGpuBindEntry,
  tables: NativeHandleTables,
): Option.Option<GPUBindingResource> => {
  const { resource } = entry;
  if (resource.kind === "buffer") {
    return toNativeBufferBinding(resource, tables);
  }
  if (resource.kind === "texture-view") {
    return Option.fromUndefinedOr(tables.views.get(resource.view));
  }
  return Option.fromUndefinedOr(tables.samplers.get(resource.sampler));
};

export const toNativeBindEntries = (
  entries: readonly WebGpuBindEntry[],
  tables: NativeHandleTables,
): GPUBindGroupEntry[] => {
  const out: GPUBindGroupEntry[] = [];
  for (const entry of entries) {
    const res = toNativeBindResource(entry, tables);
    if (Option.isSome(res)) {
      out.push({ binding: entry.binding, resource: res.value });
    }
  }
  return out;
};

const sharedPassMethods = (
  pass: GPURenderPassEncoder | GPUComputePassEncoder,
  tables: NativeHandleTables,
): Readonly<{ setBindGroup: (idx: number, group: object) => void; end: () => void }> => ({
  setBindGroup: (idx, group): void => {
    const native = tables.bindGroups.get(group);
    if (Predicate.isNotUndefined(native)) {
      pass.setBindGroup(idx, native);
    }
  },
  end: (): void => {
    pass.end();
  },
});

const wrapRenderPass = (
  pass: GPURenderPassEncoder,
  tables: NativeHandleTables,
): WebGpuRenderPassLike => ({
  ...sharedPassMethods(pass, tables),
  setPipeline: (pipe): void => {
    const native = tables.renderPipelines.get(pipe);
    if (Predicate.isNotUndefined(native)) {
      pass.setPipeline(native);
    }
  },
  setVertexBuffer: (slot, buf): void => {
    const native = tables.buffers.get(buf);
    if (Predicate.isNotUndefined(native)) {
      pass.setVertexBuffer(slot, native);
    }
  },
  setIndexBuffer: (buf, format): void => {
    const native = tables.buffers.get(buf);
    if (Predicate.isNotUndefined(native)) {
      pass.setIndexBuffer(native, format);
    }
  },
  setViewport: (...args): void => {
    pass.setViewport(args[ZERO], args[ONE], args[TWO], args[THREE], args[FOUR], args[FIVE]);
  },
  setScissorRect: (...args): void => {
    pass.setScissorRect(args[ZERO], args[ONE], args[TWO], args[THREE]);
  },
  setStencilReference: (reference): void => {
    pass.setStencilReference(reference);
  },
  setBlendConstant: (...rgba): void => {
    pass.setBlendConstant([...rgba]);
  },
  draw: (...args): void => {
    pass.draw(args[ZERO], args[ONE], args[TWO], args[THREE]);
  },
  drawIndexed: (...args): void => {
    pass.drawIndexed(args[ZERO], args[ONE], args[TWO], args[THREE], args[FOUR]);
  },
});

export const wrapComputePass = (
  pass: GPUComputePassEncoder,
  tables: NativeHandleTables,
): WebGpuComputePassLike => ({
  ...sharedPassMethods(pass, tables),
  setPipeline: (pipe): void => {
    const native = tables.computePipelines.get(pipe);
    if (Predicate.isNotUndefined(native)) {
      pass.setPipeline(native);
    }
  },
  dispatchWorkgroups: (wx, wy, wz): void => {
    pass.dispatchWorkgroups(wx, wy, wz);
  },
});

const createNoopRenderPass = (): WebGpuRenderPassLike => ({
  setPipeline: EffFunction.constVoid,
  setBindGroup: EffFunction.constVoid,
  setVertexBuffer: EffFunction.constVoid,
  setIndexBuffer: EffFunction.constVoid,
  drawIndexed: EffFunction.constVoid,
  end: EffFunction.constVoid,
});

const toNativeColorAtt = (
  view: GPUTextureView,
  clearColor: readonly [number, number, number, number],
  loadOp: NonNullable<WebGpuRenderPassSpec["loadOp"]>,
): GPURenderPassColorAttachment => {
  if (loadOp === "load") {
    return { view, loadOp: "load", storeOp: "store" };
  }
  return { view, clearValue: [...clearColor], loadOp: "clear", storeOp: "store" };
};

const toNativeDepthAtt = (
  view: GPUTextureView,
  depthLoadOp: NonNullable<WebGpuRenderPassSpec["depthLoadOp"]>,
): GPURenderPassDepthStencilAttachment => {
  if (depthLoadOp === "load") {
    return { view, depthLoadOp: "load", depthStoreOp: "store" };
  }
  return { view, depthClearValue: ONE, depthLoadOp: "clear", depthStoreOp: "store" };
};

const toNativeStencilAtt = (
  hasStencil: boolean,
  stencilLoadOp: NonNullable<WebGpuRenderPassSpec["depthLoadOp"]>,
): Pick<GPURenderPassDepthStencilAttachment, "stencilLoadOp" | "stencilStoreOp"> => {
  if (!hasStencil) {
    return {};
  }
  return { stencilLoadOp, stencilStoreOp: "store" };
};

const collectExplicitColorAtts = (
  list: NonNullable<WebGpuRenderPassSpec["colorAttachments"]>,
  loadOp: NonNullable<WebGpuRenderPassSpec["loadOp"]>,
  tables: NativeHandleTables,
): GPURenderPassColorAttachment[] => {
  const out: GPURenderPassColorAttachment[] = [];
  for (const att of list) {
    const view = tables.views.get(att.view);
    if (Predicate.isNotUndefined(view)) {
      out.push(toNativeColorAtt(view, att.clearColor, loadOp));
    }
  }
  return out;
};

const resolveNativeColorAttachments = (
  spec: WebGpuRenderPassSpec,
  tables: NativeHandleTables,
): GPURenderPassColorAttachment[] => {
  if (spec.depthOnly === true) {
    return [];
  }
  const loadOp = spec.loadOp ?? "clear";
  if (Predicate.isNotUndefined(spec.colorAttachments) && spec.colorAttachments.length > ZERO) {
    return collectExplicitColorAtts(spec.colorAttachments, loadOp, tables);
  }
  const primary = tables.views.get(spec.colorView);
  if (Predicate.isUndefined(primary)) {
    return [];
  }
  return [toNativeColorAtt(primary, spec.clearColor, loadOp)];
};

export const beginNativeRenderPass = (
  enc: GPUCommandEncoder,
  spec: WebGpuRenderPassSpec,
  tables: NativeHandleTables,
): WebGpuRenderPassLike => {
  const colorAttachments = resolveNativeColorAttachments(spec, tables);
  const depthView = tables.views.get(spec.depthView);
  if (spec.depthOnly !== true && colorAttachments.length === ZERO) {
    return createNoopRenderPass();
  }
  if (Predicate.isUndefined(depthView)) {
    return wrapRenderPass(enc.beginRenderPass({ colorAttachments }), tables);
  }
  const depthStencilAttachment = {
    ...toNativeDepthAtt(depthView, spec.depthLoadOp ?? "clear"),
    ...toNativeStencilAtt(tables.stencilViews.has(depthView), spec.depthLoadOp ?? "clear"),
  };
  return wrapRenderPass(enc.beginRenderPass({ colorAttachments, depthStencilAttachment }), tables);
};

const toNativeVertexBuffers = (
  layouts: WebGpuRenderPipelineSpec["vertexBuffers"],
): GPUVertexBufferLayout[] => {
  const out: GPUVertexBufferLayout[] = [];
  for (const layout of layouts) {
    const entry: GPUVertexBufferLayout = {
      arrayStride: layout.arrayStride,
      attributes: [...layout.attributes],
    };
    if (Predicate.isNotUndefined(layout.stepMode)) {
      entry.stepMode = layout.stepMode;
    }
    out.push(entry);
  }
  return out;
};

export const toNativeExtent3D = (
  size:
    | readonly [number, number?, number?]
    | Readonly<{ width: number; height?: number; depthOrArrayLayers?: number }>,
): GPUExtent3DDictStrict => {
  if ("width" in size) {
    return size;
  }
  return {
    width: size[ZERO],
    height: size[ONE] ?? ONE,
    depthOrArrayLayers: size[TWO] ?? ONE,
  };
};

const primitiveOf = ({
  topology = "triangle-list",
  cullMode,
  isMirrored = false,
}: WebGpuRenderPipelineSpec): GPUPrimitiveState => {
  if (isMirrored) {
    return { topology, cullMode, frontFace: "cw" };
  }
  if (topology === "line-strip") {
    return { topology, cullMode, stripIndexFormat: "uint32" };
  }
  return { topology, cullMode };
};

export const buildNativeRenderPipelineDesc = (
  spec: WebGpuRenderPipelineSpec,
  vertMod: GPUShaderModule,
  fragMod: GPUShaderModule,
): GPURenderPipelineDescriptor => {
  const base: GPURenderPipelineDescriptor = {
    layout: "auto",
    vertex: {
      module: vertMod,
      entryPoint: "main",
      buffers: toNativeVertexBuffers(spec.vertexBuffers),
    },
    fragment: { module: fragMod, entryPoint: "main", targets: [...spec.targets] },
    primitive: primitiveOf(spec),
  };
  if (spec.hasDepth === false) {
    return base;
  }
  const depthStencil: GPUDepthStencilState = {
    format: spec.depthFormat ?? "depth24plus",
    depthWriteEnabled: spec.depthWriteEnabled,
    depthCompare: spec.depthCompare,
  };
  if (Predicate.isNotUndefined(spec.depthBias)) {
    depthStencil.depthBias = spec.depthBias;
  }
  if (Predicate.isNotUndefined(spec.depthBiasSlopeScale)) {
    depthStencil.depthBiasSlopeScale = spec.depthBiasSlopeScale;
  }
  return { ...base, depthStencil: { ...depthStencil, ...spec.stencil } };
};

const isHtmlCanvasSource = (val: unknown): val is HTMLCanvasElement =>
  typeof HTMLCanvasElement !== "undefined" && val instanceof HTMLCanvasElement;

const isOffscreenCanvasSource = (val: unknown): val is OffscreenCanvas =>
  typeof OffscreenCanvas !== "undefined" && val instanceof OffscreenCanvas;

const isBitmapSource = (val: unknown): val is ImageBitmap =>
  typeof ImageBitmap !== "undefined" && val instanceof ImageBitmap;

const isImageDataSource = (val: unknown): val is ImageData =>
  typeof ImageData !== "undefined" && val instanceof ImageData;

const isHtmlImageSource = (val: unknown): val is HTMLImageElement =>
  typeof HTMLImageElement !== "undefined" && val instanceof HTMLImageElement;

const isHtmlVideoSource = (val: unknown): val is HTMLVideoElement =>
  typeof HTMLVideoElement !== "undefined" && val instanceof HTMLVideoElement;

const isExternalImageSource = (val: unknown): val is GPUCopyExternalImageSource => {
  if (isHtmlCanvasSource(val) || isOffscreenCanvasSource(val)) {
    return true;
  }
  if (isBitmapSource(val) || isImageDataSource(val)) {
    return true;
  }
  return isHtmlImageSource(val) || isHtmlVideoSource(val);
};

const writeNativeTexture = (
  device: GPUDevice,
  tables: NativeHandleTables,
  args: Readonly<Parameters<WebGpuQueueLike["writeTexture"]>>,
): void => {
  const dest = args[ZERO];
  const nativeTex = tables.textures.get(dest.texture);
  if (Predicate.isUndefined(nativeTex)) {
    return;
  }
  const target: GPUTexelCopyTextureInfo = { texture: nativeTex };
  if (Predicate.isNotUndefined(dest.mipLevel)) {
    target.mipLevel = dest.mipLevel;
  }
  if (Predicate.isNotUndefined(dest.origin)) {
    target.origin = [...dest.origin];
  }
  device.queue.writeTexture(target, args[ONE], args[TWO], args[THREE]);
};

const copyNativeExternalImage = (
  device: GPUDevice,
  tables: NativeHandleTables,
  args: Readonly<Parameters<NonNullable<WebGpuQueueLike["copyExternalImageToTexture"]>>>,
): void => {
  const [src, dst, copySize] = args;
  const nativeTex = tables.textures.get(dst.texture);
  if (Predicate.isUndefined(nativeTex) || !isExternalImageSource(src.source)) {
    return;
  }
  device.queue.copyExternalImageToTexture(
    { source: src.source, flipY: src.flipY === true },
    { texture: nativeTex, premultipliedAlpha: dst.premultipliedAlpha === true },
    copySize,
  );
};

export const wrapQueue = (device: GPUDevice, tables: NativeHandleTables): WebGpuQueueLike => ({
  writeBuffer: (...args): void => {
    const nativeBuf = tables.buffers.get(args[ZERO]);
    if (Predicate.isNotUndefined(nativeBuf)) {
      device.queue.writeBuffer(nativeBuf, args[ONE], args[TWO], args[THREE], args[FOUR]);
    }
  },
  writeTexture: (...args): void => {
    writeNativeTexture(device, tables, args);
  },
  copyExternalImageToTexture: (...args): void => {
    copyNativeExternalImage(device, tables, args);
  },
  submit: (commandBuffers): void => {
    const cmds: GPUCommandBuffer[] = [];
    for (const item of commandBuffers) {
      const cmd = tables.cmdBuffers.get(item);
      if (Predicate.isNotUndefined(cmd)) {
        cmds.push(cmd);
      }
    }
    device.queue.submit(cmds);
  },
  onSubmittedWorkDone: (): Promise<void> => device.queue.onSubmittedWorkDone(),
});

export const readDeviceLostPromise = (device: GPUDevice): Promise<DeviceLostInfo> | undefined => {
  if (!("lost" in device) || Predicate.isUndefined(device.lost)) {
    return Option.getOrUndefined(Option.none());
  }
  const { lost } = device;
  return Effect.runPromise(
    Effect.promise(() => lost).pipe(
      Effect.map((info): DeviceLostInfo => ({ reason: info.reason, message: info.message })),
    ),
  );
};
