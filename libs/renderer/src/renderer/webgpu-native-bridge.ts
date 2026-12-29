import { FOUR, ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { Function as EffFunction, Option, Predicate } from "effect";

import type {
  WebGpuBindEntry,
  WebGpuBindGroupSpec,
  WebGpuBufferLike,
  WebGpuCommandEncoderLike,
  WebGpuComputePassLike,
  WebGpuComputePipelineSpec,
  WebGpuDeviceLike,
  WebGpuPipelineLike,
  WebGpuQueueLike,
  WebGpuRenderPassLike,
  WebGpuRenderPassSpec,
  WebGpuRenderPipelineSpec,
  WebGpuTextureLike,
} from "./scene-types.ts";

/** @hime5 effect-three.renderer.webgpu-bridge.tables */
interface NativeHandleTables {
  readonly modules: WeakMap<object, GPUShaderModule>;
  readonly buffers: WeakMap<WebGpuBufferLike, GPUBuffer>;
  readonly textures: WeakMap<WebGpuTextureLike, GPUTexture>;
  readonly views: WeakMap<object, GPUTextureView>;
  readonly samplers: WeakMap<object, GPUSampler>;
  readonly layouts: WeakMap<object, GPUBindGroupLayout>;
  readonly renderPipelines: WeakMap<WebGpuPipelineLike, GPURenderPipeline>;
  readonly computePipelines: WeakMap<WebGpuPipelineLike, GPUComputePipeline>;
  readonly bindGroups: WeakMap<object, GPUBindGroup>;
  readonly cmdBuffers: WeakMap<object, GPUCommandBuffer>;
}

const makeTables = (): NativeHandleTables => ({
  modules: new WeakMap(),
  buffers: new WeakMap(),
  textures: new WeakMap(),
  views: new WeakMap(),
  samplers: new WeakMap(),
  layouts: new WeakMap(),
  renderPipelines: new WeakMap(),
  computePipelines: new WeakMap(),
  bindGroups: new WeakMap(),
  cmdBuffers: new WeakMap(),
});

const wrapTexture = (tex: GPUTexture, tables: NativeHandleTables): WebGpuTextureLike => {
  const handle: WebGpuTextureLike = {
    createView: (descriptor): object => {
      const view = tex.createView(descriptor);
      tables.views.set(view, view);
      return view;
    },
    destroy: (): void => {
      tex.destroy();
    },
  };
  tables.textures.set(handle, tex);
  return handle;
};

const wrapPipeline = (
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

const toNativeBindEntries = (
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
): Readonly<{
  setBindGroup: (idx: number, group: object) => void;
  end: () => void;
}> => ({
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
  drawIndexed: (...args): void => {
    pass.drawIndexed(args[ZERO], args[ONE], args[TWO], args[THREE], args[FOUR]);
  },
});

const wrapComputePass = (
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

const beginNativeRenderPass = (
  enc: GPUCommandEncoder,
  spec: WebGpuRenderPassSpec,
  tables: NativeHandleTables,
): WebGpuRenderPassLike => {
  const colorView = tables.views.get(spec.colorView);
  const depthView = tables.views.get(spec.depthView);
  if (Predicate.isUndefined(colorView) || Predicate.isUndefined(depthView)) {
    return createNoopRenderPass();
  }
  const pass = enc.beginRenderPass({
    colorAttachments: [
      { view: colorView, clearValue: [...spec.clearColor], loadOp: "clear", storeOp: "store" },
    ],
    depthStencilAttachment: {
      view: depthView,
      depthClearValue: ONE,
      depthLoadOp: "clear",
      depthStoreOp: "store",
    },
  });
  return wrapRenderPass(pass, tables);
};

const wrapQueue = (device: GPUDevice, tables: NativeHandleTables): WebGpuQueueLike => ({
  writeBuffer: (...args): void => {
    const nativeBuf = tables.buffers.get(args[ZERO]);
    if (Predicate.isNotUndefined(nativeBuf)) {
      device.queue.writeBuffer(nativeBuf, args[ONE], args[TWO], args[THREE], args[FOUR]);
    }
  },
  writeTexture: (...args): void => {
    const nativeTex = tables.textures.get(args[ZERO].texture);
    if (Predicate.isNotUndefined(nativeTex)) {
      device.queue.writeTexture({ texture: nativeTex }, args[ONE], args[TWO], args[THREE]);
    }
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
});

class NativeWebGpuBridge implements WebGpuDeviceLike {
  readonly #device: GPUDevice;
  readonly #tables: NativeHandleTables;
  public readonly queue: WebGpuQueueLike;

  public constructor(device: GPUDevice) {
    this.#device = device;
    this.#tables = makeTables();
    this.queue = wrapQueue(device, this.#tables);
  }

  public registerExternalTexture(tex: GPUTexture): WebGpuTextureLike {
    return wrapTexture(tex, this.#tables);
  }

  public createShaderModule(descriptor: GPUShaderModuleDescriptor): object {
    const mod = this.#device.createShaderModule(descriptor);
    this.#tables.modules.set(mod, mod);
    return mod;
  }

  public createBuffer(descriptor: GPUBufferDescriptor): WebGpuBufferLike {
    const buf = this.#device.createBuffer(descriptor);
    this.#tables.buffers.set(buf, buf);
    return buf;
  }

  public createTexture(descriptor: GPUTextureDescriptor): WebGpuTextureLike {
    return wrapTexture(this.#device.createTexture(descriptor), this.#tables);
  }

  public createSampler(descriptor?: GPUSamplerDescriptor): object {
    const sampler = this.#device.createSampler(descriptor);
    this.#tables.samplers.set(sampler, sampler);
    return sampler;
  }

  public createRenderPipeline(spec: WebGpuRenderPipelineSpec): WebGpuPipelineLike {
    const vertMod = this.#tables.modules.get(spec.vertModule);
    const fragMod = this.#tables.modules.get(spec.fragModule);
    if (Predicate.isUndefined(vertMod) || Predicate.isUndefined(fragMod)) {
      return { getBindGroupLayout: (): object => ({}) };
    }
    const nativePipe = this.#device.createRenderPipeline({
      layout: "auto",
      vertex: { module: vertMod, entryPoint: "main", buffers: [...spec.vertexBuffers] },
      fragment: { module: fragMod, entryPoint: "main", targets: [...spec.targets] },
      primitive: { topology: "triangle-list", cullMode: spec.cullMode },
      depthStencil: {
        format: "depth24plus",
        depthWriteEnabled: spec.depthWriteEnabled,
        depthCompare: spec.depthCompare,
      },
    });
    const wrapped = wrapPipeline(nativePipe, this.#tables);
    this.#tables.renderPipelines.set(wrapped, nativePipe);
    return wrapped;
  }

  public createComputePipeline(spec: WebGpuComputePipelineSpec): WebGpuPipelineLike {
    const mod = this.#tables.modules.get(spec.module);
    if (Predicate.isUndefined(mod)) {
      return { getBindGroupLayout: (): object => ({}) };
    }
    const nativePipe = this.#device.createComputePipeline({
      layout: "auto",
      compute: { module: mod, entryPoint: spec.entryPoint },
    });
    const wrapped = wrapPipeline(nativePipe, this.#tables);
    this.#tables.computePipelines.set(wrapped, nativePipe);
    return wrapped;
  }

  public createBindGroup(spec: WebGpuBindGroupSpec): object {
    const layout = this.#tables.layouts.get(spec.layout);
    if (Predicate.isUndefined(layout)) {
      return {};
    }
    const group = this.#device.createBindGroup({
      layout,
      entries: toNativeBindEntries(spec.entries, this.#tables),
    });
    this.#tables.bindGroups.set(group, group);
    return group;
  }

  public createCommandEncoder(): WebGpuCommandEncoderLike {
    const enc = this.#device.createCommandEncoder();
    const tables = this.#tables;
    return {
      beginRenderPass: (spec): WebGpuRenderPassLike => beginNativeRenderPass(enc, spec, tables),
      beginComputePass: (): WebGpuComputePassLike =>
        wrapComputePass(enc.beginComputePass(), tables),
      copyTextureToBuffer: (source, destination, copySize): void => {
        const nativeTex = tables.textures.get(source.texture);
        const nativeBuf = tables.buffers.get(destination.buffer);
        if (Predicate.isNotUndefined(nativeTex) && Predicate.isNotUndefined(nativeBuf)) {
          enc.copyTextureToBuffer(
            { texture: nativeTex, origin: [...source.origin] },
            {
              buffer: nativeBuf,
              bytesPerRow: destination.bytesPerRow,
              rowsPerImage: destination.rowsPerImage,
            },
            copySize,
          );
        }
      },
      finish: (): object => {
        const cmd = enc.finish();
        tables.cmdBuffers.set(cmd, cmd);
        return cmd;
      },
    };
  }

  public destroy(): void {
    this.#device.destroy();
  }
}

export const isNativeGpuDevice = (device: GPUDevice | WebGpuDeviceLike): device is GPUDevice =>
  "features" in device && "limits" in device;

export const wrapNativeGpuDevice = (
  device: GPUDevice | WebGpuDeviceLike,
): Readonly<{
  device: WebGpuDeviceLike;
  wrapSwapTexture: (tex: GPUTexture) => WebGpuTextureLike;
}> => {
  if (isNativeGpuDevice(device)) {
    const bridge = new NativeWebGpuBridge(device);
    return {
      device: bridge,
      wrapSwapTexture: (tex) => bridge.registerExternalTexture(tex),
    };
  }
  return {
    device,
    wrapSwapTexture: (tex) => tex,
  };
};
