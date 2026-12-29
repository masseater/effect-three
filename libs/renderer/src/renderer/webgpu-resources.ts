import { BYTE_MAX, FOUR, ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { Option } from "effect";

import type {
  BufferGeometry,
  MaterialDescriptor,
  TextureDescriptor,
  ToneMappingKind,
} from "#/types.ts";

import { compileMaterialShaders } from "./material-shaders.ts";
import { combineFlags } from "./scene-types.ts";
import type {
  WebGpuBufferLike,
  WebGpuDeviceLike,
  WebGpuPipelineLike,
  WebGpuRenderPipelineSpec,
  WebGpuTextureLike,
} from "./scene-types.ts";
import { extractGeometryData, float32ToRgbaBytes } from "./scene-utils.ts";
import {
  GPU_BUF_COPY_DST,
  GPU_BUF_INDEX,
  GPU_BUF_UNIFORM,
  GPU_BUF_VERTEX,
  GPU_NORMAL_OFFSET_BYTES,
  GPU_TEX_BINDING,
  GPU_TEX_COPY_DST,
  GPU_TEX_COPY_SRC,
  GPU_TEX_RENDER_ATTACHMENT,
  GPU_UV_OFFSET_BYTES,
  GPU_VERTEX_STRIDE_BYTES,
  alignBufferSize,
  interleaveVertexData,
} from "./webgpu-pack.ts";

/** @hime5 effect-three.renderer.webgpu-res.white-texel */
const WHITE_RGBA = new Uint8Array([BYTE_MAX, BYTE_MAX, BYTE_MAX, BYTE_MAX]);

/** @hime5 effect-three.renderer.webgpu-res.geom-buffers */
interface GpuGeomBuffers {
  readonly vertexBuffer: WebGpuBufferLike;
  readonly indexBuffer: WebGpuBufferLike;
  readonly indexCount: number;
}

/** @hime5 effect-three.renderer.webgpu-res.targets */
interface GpuRenderTargets {
  readonly width: number;
  readonly height: number;
  readonly format: GPUTextureFormat;
  readonly colorTexture: WebGpuTextureLike;
  readonly depthTexture: WebGpuTextureLike;
}

/** @hime5 effect-three.renderer.webgpu-res.tracker */
export interface WebGpuResourceTracker {
  readonly getPipeline: (
    material: MaterialDescriptor,
    toneMapping: ToneMappingKind,
    colorFormat: GPUTextureFormat,
  ) => WebGpuPipelineLike;
  readonly getGeometryBuffers: (geometry: BufferGeometry) => GpuGeomBuffers;
  readonly getTexture: (descriptor: TextureDescriptor) => WebGpuTextureLike;
  readonly getWhiteTexture: () => WebGpuTextureLike;
  readonly getSampler: () => object;
  readonly writeLightUniform: (data: Float32Array) => WebGpuBufferLike;
  readonly writeDrawUniform: (slot: number, data: Float32Array) => WebGpuBufferLike;
  readonly writeMaterialUniform: (slot: number, data: Float32Array) => WebGpuBufferLike;
  readonly ensureTargets: (
    width: number,
    height: number,
    format: GPUTextureFormat,
  ) => GpuRenderTargets;
  readonly dispose: () => void;
}

const gpuCullMode = (side: MaterialDescriptor["side"]): GPUCullMode => {
  if (side === "double") {
    return "none";
  }
  if (side === "back") {
    return "front";
  }
  return "back";
};

const gpuDepthCompare = (depthTest: boolean): GPUCompareFunction => {
  if (depthTest) {
    return "less-equal";
  }
  return "always";
};

const gpuBlendState = (material: MaterialDescriptor): Option.Option<GPUBlendState> => {
  const opaqueNormal =
    material.blending === "normal" && !material.transparent && material.opacity >= ONE;
  if (material.blending === "none" || opaqueNormal) {
    return Option.none();
  }
  if (material.blending === "additive") {
    return Option.some({
      color: { srcFactor: "src-alpha", dstFactor: "one", operation: "add" },
      alpha: { srcFactor: "one", dstFactor: "one", operation: "add" },
    });
  }
  if (material.blending === "subtractive") {
    return Option.some({
      color: { srcFactor: "src-alpha", dstFactor: "one", operation: "reverse-subtract" },
      alpha: { srcFactor: "one", dstFactor: "one", operation: "add" },
    });
  }
  if (material.blending === "multiply") {
    return Option.some({
      color: { srcFactor: "dst", dstFactor: "one-minus-src-alpha", operation: "add" },
      alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
    });
  }
  return Option.some({
    color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
    alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
  });
};

const buildPipelineDescriptor = (
  spec: Readonly<{
    vertModule: object;
    fragModule: object;
    material: MaterialDescriptor;
    colorFormat: GPUTextureFormat;
  }>,
): WebGpuRenderPipelineSpec => {
  const blend = gpuBlendState(spec.material);
  let target: GPUColorTargetState = { format: spec.colorFormat };
  if (Option.isSome(blend)) {
    target = { format: spec.colorFormat, blend: blend.value };
  }
  return {
    vertModule: spec.vertModule,
    fragModule: spec.fragModule,
    vertexBuffers: [
      {
        arrayStride: GPU_VERTEX_STRIDE_BYTES,
        attributes: [
          { shaderLocation: ZERO, offset: ZERO, format: "float32x3" },
          { shaderLocation: ONE, offset: GPU_NORMAL_OFFSET_BYTES, format: "float32x3" },
          { shaderLocation: TWO, offset: GPU_UV_OFFSET_BYTES, format: "float32x2" },
        ],
      },
    ],
    targets: [target],
    cullMode: gpuCullMode(spec.material.side),
    depthWriteEnabled: spec.material.depthWrite,
    depthCompare: gpuDepthCompare(spec.material.depthTest),
  };
};

const pipelineCacheKey = (
  material: MaterialDescriptor,
  toneMapping: ToneMappingKind,
  colorFormat: GPUTextureFormat,
): string => {
  const vHook = Option.getOrElse(material.hooks.vertexNode, () => "");
  const fHook = Option.getOrElse(material.hooks.fragmentNode, () => "");
  return `${material.kind}:${toneMapping}:${colorFormat}:${material.side}:${material.blending}:${String(material.depthTest)}:${String(material.depthWrite)}:${vHook}:${fHook}`;
};

const writeGpuBuffer = (
  device: WebGpuDeviceLike,
  buffer: WebGpuBufferLike,
  data: ArrayBufferView,
): void => {
  device.queue.writeBuffer(buffer, ZERO, data.buffer, data.byteOffset, data.byteLength);
};

const resolveTexBytes = (
  descriptor: TextureDescriptor,
): Readonly<{ bytes: Uint8Array<ArrayBuffer>; width: number; height: number }> => {
  if (Option.isSome(descriptor.data)) {
    return {
      bytes: float32ToRgbaBytes(descriptor.data.value),
      width: Math.max(ONE, Math.trunc(descriptor.width)),
      height: Math.max(ONE, Math.trunc(descriptor.height)),
    };
  }
  return { bytes: WHITE_RGBA, width: ONE, height: ONE };
};

const createGpuTexFromDescriptor = (
  device: WebGpuDeviceLike,
  descriptor: TextureDescriptor,
): WebGpuTextureLike => {
  const payload = resolveTexBytes(descriptor);
  const texture = device.createTexture({
    size: { width: payload.width, height: payload.height, depthOrArrayLayers: ONE },
    format: "rgba8unorm",
    usage: combineFlags([GPU_TEX_BINDING, GPU_TEX_COPY_DST]),
  });
  device.queue.writeTexture(
    { texture },
    payload.bytes.buffer,
    { bytesPerRow: payload.width * FOUR, rowsPerImage: payload.height },
    { width: payload.width, height: payload.height, depthOrArrayLayers: ONE },
  );
  return texture;
};

const uploadGpuGeometry = (device: WebGpuDeviceLike, geometry: BufferGeometry): GpuGeomBuffers => {
  const data = extractGeometryData(geometry);
  const interleaved = interleaveVertexData(data);
  const vertexBuffer = device.createBuffer({
    size: alignBufferSize(interleaved.byteLength),
    usage: combineFlags([GPU_BUF_VERTEX, GPU_BUF_COPY_DST]),
  });
  const indexBuffer = device.createBuffer({
    size: alignBufferSize(data.indices.byteLength),
    usage: combineFlags([GPU_BUF_INDEX, GPU_BUF_COPY_DST]),
  });
  writeGpuBuffer(device, vertexBuffer, interleaved);
  writeGpuBuffer(device, indexBuffer, data.indices);
  return { vertexBuffer, indexBuffer, indexCount: data.indexCount };
};

const createColorAndDepthTextures = (
  device: WebGpuDeviceLike,
  spec: Readonly<{ width: number; height: number; format: GPUTextureFormat }>,
): GpuRenderTargets => {
  const colorTexture = device.createTexture({
    size: { width: spec.width, height: spec.height, depthOrArrayLayers: ONE },
    format: spec.format,
    usage: combineFlags([GPU_TEX_RENDER_ATTACHMENT, GPU_TEX_COPY_SRC, GPU_TEX_BINDING]),
  });
  const depthTexture = device.createTexture({
    size: { width: spec.width, height: spec.height, depthOrArrayLayers: ONE },
    format: "depth24plus",
    usage: GPU_TEX_RENDER_ATTACHMENT,
  });
  return {
    width: spec.width,
    height: spec.height,
    format: spec.format,
    colorTexture,
    depthTexture,
  };
};

const destroyGpuTargets = (targets: GpuRenderTargets): void => {
  targets.colorTexture.destroy();
  targets.depthTexture.destroy();
};

const allocUniformBuffer = (device: WebGpuDeviceLike, byteLength: number): WebGpuBufferLike =>
  device.createBuffer({
    size: alignBufferSize(byteLength),
    usage: combineFlags([GPU_BUF_UNIFORM, GPU_BUF_COPY_DST]),
  });

class GpuResourcePool implements WebGpuResourceTracker {
  readonly #device: WebGpuDeviceLike;
  readonly #buffers: WebGpuBufferLike[] = [];
  readonly #textures: WebGpuTextureLike[] = [];
  readonly #pipelines = new Map<string, WebGpuPipelineLike>();
  readonly #geoms = new WeakMap<BufferGeometry, GpuGeomBuffers>();
  readonly #texMap = new WeakMap<TextureDescriptor, WebGpuTextureLike>();
  readonly #drawSlots = new Map<number, WebGpuBufferLike>();
  readonly #matSlots = new Map<number, WebGpuBufferLike>();
  #lightUniform: Option.Option<WebGpuBufferLike> = Option.none();
  #whiteTex: Option.Option<WebGpuTextureLike> = Option.none();
  #sampler: Option.Option<object> = Option.none();
  #targets: Option.Option<GpuRenderTargets> = Option.none();

  public constructor(device: WebGpuDeviceLike) {
    this.#device = device;
  }

  #allocAndTrackUniform(byteLength: number): WebGpuBufferLike {
    const created = allocUniformBuffer(this.#device, byteLength);
    this.#buffers.push(created);
    return created;
  }

  public getPipeline(
    material: MaterialDescriptor,
    toneMapping: ToneMappingKind,
    colorFormat: GPUTextureFormat,
  ): WebGpuPipelineLike {
    const key = pipelineCacheKey(material, toneMapping, colorFormat);
    return this.#pipelines.getOrInsertComputed(key, () => {
      const compiled = compileMaterialShaders({ material, toneMapping });
      const vertModule = this.#device.createShaderModule({ code: compiled.vertexWgsl });
      const fragModule = this.#device.createShaderModule({ code: compiled.fragmentWgsl });
      return this.#device.createRenderPipeline(
        buildPipelineDescriptor({ vertModule, fragModule, material, colorFormat }),
      );
    });
  }

  public getGeometryBuffers(geometry: BufferGeometry): GpuGeomBuffers {
    return this.#geoms.getOrInsertComputed(geometry, () => {
      const entry = uploadGpuGeometry(this.#device, geometry);
      this.#buffers.push(entry.vertexBuffer, entry.indexBuffer);
      return entry;
    });
  }

  public getTexture(descriptor: TextureDescriptor): WebGpuTextureLike {
    return this.#texMap.getOrInsertComputed(descriptor, () => {
      const texture = createGpuTexFromDescriptor(this.#device, descriptor);
      this.#textures.push(texture);
      return texture;
    });
  }

  public getWhiteTexture(): WebGpuTextureLike {
    if (Option.isSome(this.#whiteTex)) {
      return this.#whiteTex.value;
    }
    const texture = this.#device.createTexture({
      size: { width: ONE, height: ONE, depthOrArrayLayers: ONE },
      format: "rgba8unorm",
      usage: combineFlags([GPU_TEX_BINDING, GPU_TEX_COPY_DST]),
    });
    this.#device.queue.writeTexture(
      { texture },
      WHITE_RGBA.buffer,
      { bytesPerRow: FOUR, rowsPerImage: ONE },
      { width: ONE, height: ONE, depthOrArrayLayers: ONE },
    );
    this.#textures.push(texture);
    this.#whiteTex = Option.some(texture);
    return texture;
  }

  public getSampler(): object {
    if (Option.isSome(this.#sampler)) {
      return this.#sampler.value;
    }
    const sampler = this.#device.createSampler({
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge",
      magFilter: "linear",
      minFilter: "linear",
    });
    this.#sampler = Option.some(sampler);
    return sampler;
  }

  #resetPoolState(): void {
    this.#buffers.length = ZERO;
    this.#textures.length = ZERO;
    this.#drawSlots.clear();
    this.#matSlots.clear();
    this.#lightUniform = Option.none();
    this.#pipelines.clear();
  }

  public writeLightUniform(data: Float32Array): WebGpuBufferLike {
    const buffer = Option.getOrElse(this.#lightUniform, () => {
      const created = this.#allocAndTrackUniform(data.byteLength);
      this.#lightUniform = Option.some(created);
      return created;
    });
    writeGpuBuffer(this.#device, buffer, data);
    return buffer;
  }

  public writeDrawUniform(slot: number, data: Float32Array): WebGpuBufferLike {
    const buffer = this.#drawSlots.getOrInsertComputed(slot, () =>
      this.#allocAndTrackUniform(data.byteLength),
    );
    writeGpuBuffer(this.#device, buffer, data);
    return buffer;
  }

  public writeMaterialUniform(slot: number, data: Float32Array): WebGpuBufferLike {
    const buffer = this.#matSlots.getOrInsertComputed(slot, () =>
      this.#allocAndTrackUniform(data.byteLength),
    );
    writeGpuBuffer(this.#device, buffer, data);
    return buffer;
  }

  public ensureTargets(width: number, height: number, format: GPUTextureFormat): GpuRenderTargets {
    if (
      Option.isSome(this.#targets) &&
      this.#targets.value.width === width &&
      this.#targets.value.height === height &&
      this.#targets.value.format === format
    ) {
      return this.#targets.value;
    }
    if (Option.isSome(this.#targets)) {
      destroyGpuTargets(this.#targets.value);
    }
    const created = createColorAndDepthTextures(this.#device, { width, height, format });
    this.#targets = Option.some(created);
    return created;
  }

  public dispose(): void {
    for (const buf of this.#buffers) {
      buf.destroy();
    }
    for (const tex of this.#textures) {
      tex.destroy();
    }
    if (Option.isSome(this.#targets)) {
      destroyGpuTargets(this.#targets.value);
      this.#targets = Option.none();
    }
    this.#resetPoolState();
  }
}

export const createWebGpuTracker = (device: WebGpuDeviceLike): WebGpuResourceTracker =>
  new GpuResourcePool(device);
