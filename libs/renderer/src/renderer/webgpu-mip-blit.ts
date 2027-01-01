import { ONE, THREE, ZERO } from "@effect-three/core/numbers";
import { Array as EffArray, Option, Predicate } from "effect";

import type {
  RenderTargetHandle,
  TextureDescriptor,
  TextureFormat,
  TextureInput,
} from "#/types.ts";

import { normalizeTextureInput } from "./backend-shared.ts";
import type { UserTextureKind } from "./material-shader-chunks.ts";
import type {
  ViewportTextureKind,
  WebGpuDeviceLike,
  WebGpuPipelineLike,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "./scene-types.ts";
import { resolveGpuTextureFormat } from "./texture-formats.ts";

/** @hime5 effect-three.renderer.webgpu-mip-blit.tex-lookup-host */
interface UserTexLookupHost {
  readonly getViewportTexture: (kind: ViewportTextureKind) => Option.Option<WebGpuTextureLike>;
  readonly ensureRenderTarget: (
    rt: RenderTargetHandle,
  ) => Readonly<{ colorTextures: readonly WebGpuTextureLike[] }>;
  readonly getTexture: (input: TextureInput) => WebGpuTextureLike;
  readonly getFallbackTexture: (kind: UserTextureKind) => WebGpuTextureLike;
}

/** @hime5 effect-three.renderer.webgpu-pack.blit-vert */
const MIP_BLIT_VERT_WGSL = EffArray.join(
  [
    "struct BlitOut { @builtin(position) pos: vec4<f32>, @location(0) uv: vec2<f32> }",
    "@vertex fn main(@builtin(vertex_index) idx: u32) -> BlitOut {",
    "  var pts = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));",
    "  var uvs = array<vec2<f32>, 3>(vec2<f32>(0.0, 1.0), vec2<f32>(2.0, 1.0), vec2<f32>(0.0, -1.0));",
    "  return BlitOut(vec4<f32>(pts[idx], 0.0, 1.0), uvs[idx]);",
    "}",
  ],
  "\n",
);

/** @hime5 effect-three.renderer.webgpu-pack.blit-frag */
const MIP_BLIT_FRAG_WGSL = EffArray.join(
  [
    "@group(0) @binding(0) var srcTex: texture_2d<f32>;",
    "@group(0) @binding(1) var srcSmp: sampler;",
    "@fragment fn main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {",
    "  return textureSample(srcTex, srcSmp, uv);",
    "}",
  ],
  "\n",
);

/** @hime5 effect-three.renderer.webgpu-pack.blit-pipes */
const MIP_BLIT_PIPELINES = new WeakMap<WebGpuDeviceLike, Map<string, WebGpuPipelineLike>>();

/** @hime5 effect-three.renderer.webgpu-pack.blit-samplers */
const MIP_BLIT_SAMPLERS = new WeakMap<WebGpuDeviceLike, object>();

export const canGpuBlitMipmaps = (format: TextureFormat): boolean =>
  format === "rgba8unorm" ||
  format === "rg8unorm" ||
  format === "r8unorm" ||
  format === "rgba16float" ||
  format === "rg16float";

const getMipBlitPipeline = (
  device: WebGpuDeviceLike,
  format: WebGpuTextureFormat,
): WebGpuPipelineLike =>
  MIP_BLIT_PIPELINES.getOrInsertComputed(
    device,
    () => new Map<string, WebGpuPipelineLike>(),
  ).getOrInsertComputed(format, () =>
    device.createRenderPipeline({
      vertModule: device.createShaderModule({ code: MIP_BLIT_VERT_WGSL }),
      fragModule: device.createShaderModule({ code: MIP_BLIT_FRAG_WGSL }),
      vertexBuffers: [],
      targets: [{ format }],
      cullMode: "none",
      depthWriteEnabled: false,
      depthCompare: "always",
      hasDepth: false,
    }),
  );

const getMipBlitSampler = (device: WebGpuDeviceLike): object =>
  MIP_BLIT_SAMPLERS.getOrInsertComputed(device, () =>
    device.createSampler({
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge",
      magFilter: "linear",
      minFilter: "linear",
    }),
  );

const encodeBlitMipLevel = (
  device: WebGpuDeviceLike,
  enc: ReturnType<WebGpuDeviceLike["createCommandEncoder"]>,
  spec: Readonly<{
    tex: WebGpuTextureLike;
    pipe: WebGpuPipelineLike;
    sampler: object;
    mip: number;
    layer: number;
  }>,
): void => {
  const srcView = spec.tex.createView({
    dimension: "2d",
    baseMipLevel: spec.mip - ONE,
    mipLevelCount: ONE,
    baseArrayLayer: spec.layer,
    arrayLayerCount: ONE,
  });
  const dstView = spec.tex.createView({
    dimension: "2d",
    baseMipLevel: spec.mip,
    mipLevelCount: ONE,
    baseArrayLayer: spec.layer,
    arrayLayerCount: ONE,
  });
  const bg = device.createBindGroup({
    layout: spec.pipe.getBindGroupLayout(ZERO),
    entries: [
      { binding: ZERO, resource: { kind: "texture-view", view: srcView } },
      { binding: ONE, resource: { kind: "sampler", sampler: spec.sampler } },
    ],
  });
  const pass = enc.beginRenderPass({
    colorView: dstView,
    clearColor: [ZERO, ZERO, ZERO, ZERO],
    depthView: {},
  });
  pass.setPipeline(spec.pipe);
  pass.setBindGroup(ZERO, bg);
  if (Predicate.isNotUndefined(pass.draw)) {
    pass.draw(THREE, ONE, ZERO, ZERO);
  }
  pass.end();
};

export const generateGpuBlitMipmaps = (
  device: WebGpuDeviceLike,
  tex: WebGpuTextureLike,
  spec: Readonly<{ format: TextureFormat; mipLevelCount: number; layer: number }>,
): void => {
  if (spec.mipLevelCount <= ONE || !canGpuBlitMipmaps(spec.format)) {
    return;
  }
  const pipe = getMipBlitPipeline(device, resolveGpuTextureFormat(spec.format));
  const sampler = getMipBlitSampler(device);
  const enc = device.createCommandEncoder();
  for (let mip = ONE; mip < spec.mipLevelCount; mip += ONE) {
    encodeBlitMipLevel(device, enc, { tex, pipe, sampler, mip, layer: spec.layer });
  }
  device.queue.submit([enc.finish()]);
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

const resolveViewportTexTarget = (
  tracker: UserTexLookupHost,
  raw: unknown,
): Option.Option<WebGpuTextureLike> => {
  if (raw === "tsl_viewport_depth_texture") {
    return tracker.getViewportTexture("depth");
  }
  if (raw === "tsl_viewport_texture") {
    return tracker.getViewportTexture("color");
  }
  return Option.none();
};

const resolveUnwrappedTexture = (
  tracker: UserTexLookupHost,
  unwrapped: unknown,
  kind: UserTextureKind,
): Readonly<{ texture: WebGpuTextureLike; descOpt: Option.Option<TextureDescriptor> }> => {
  if (isRenderTargetHandleLike(unwrapped)) {
    const first = tracker.ensureRenderTarget(unwrapped).colorTextures[ZERO];
    if (Predicate.isNotUndefined(first)) {
      return { texture: first, descOpt: Option.some(normalizeTextureInput(unwrapped.texture)) };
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

export const resolveUserTextureTarget = (
  tracker: UserTexLookupHost,
  raw: unknown,
  kind: UserTextureKind,
): Readonly<{ texture: WebGpuTextureLike; descOpt: Option.Option<TextureDescriptor> }> => {
  const vpOpt = resolveViewportTexTarget(tracker, raw);
  if (Option.isSome(vpOpt)) {
    return { texture: vpOpt.value, descOpt: Option.none() };
  }
  return resolveUnwrappedTexture(tracker, unwrapCubeRt(raw), kind);
};
