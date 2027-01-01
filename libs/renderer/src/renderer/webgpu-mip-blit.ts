import { ONE, THREE, ZERO } from "@effect-three/core/numbers";
import { dataTexture } from "@effect-three/shading/textures";
import { Option, Predicate } from "effect";

import type { RenderTargetHandle, TextureDescriptor, TextureInput } from "#/types.ts";

import { normalizeTextureInput } from "./backend-shared.ts";
import type { UserTextureKind } from "./material-shader-chunks.ts";
import type {
  ViewportTextureKind,
  WebGpuDeviceLike,
  WebGpuPipelineLike,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "./scene-types.ts";
import { wgslCopyShaders } from "./screen-copy-shaders.ts";
import { viewportKindOf } from "./viewport-textures.ts";

/** @hime5 effect-three.renderer.webgpu-mip-blit.tex-lookup-host */
interface UserTexLookupHost {
  readonly getViewportTexture: (kind: ViewportTextureKind) => Option.Option<WebGpuTextureLike>;
  readonly ensureRenderTarget: (
    rt: RenderTargetHandle,
  ) => Readonly<{ colorTextures: readonly WebGpuTextureLike[] }>;
  readonly getTexture: (input: TextureInput) => WebGpuTextureLike;
  readonly getFallbackTexture: (kind: UserTextureKind) => WebGpuTextureLike;
}

/** @hime5 effect-three.renderer.webgpu-pack.blit-pipes */
const MIP_BLIT_PIPELINES = new WeakMap<WebGpuDeviceLike, Map<string, WebGpuPipelineLike>>();

/** @hime5 effect-three.renderer.webgpu-pack.blit-samplers */
const MIP_BLIT_SAMPLERS = new WeakMap<WebGpuDeviceLike, object>();

export const canGpuBlitMipmaps = (format: WebGpuTextureFormat): boolean =>
  format === "rgba8unorm" ||
  format === "rgba8unorm-srgb" ||
  format === "bgra8unorm" ||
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
  ).getOrInsertComputed(format, () => {
    const { vertex, fragment } = wgslCopyShaders();
    return device.createRenderPipeline({
      vertModule: device.createShaderModule({ code: vertex }),
      fragModule: device.createShaderModule({ code: fragment }),
      vertexBuffers: [],
      targets: [{ format }],
      cullMode: "none",
      depthWriteEnabled: false,
      depthCompare: "always",
      hasDepth: false,
    });
  });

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

export const encodeGpuMipChain = (
  device: WebGpuDeviceLike,
  enc: ReturnType<WebGpuDeviceLike["createCommandEncoder"]>,
  spec: Readonly<{
    tex: WebGpuTextureLike;
    format: WebGpuTextureFormat;
    mipLevelCount: number;
    layer: number;
  }>,
): void => {
  const pipe = getMipBlitPipeline(device, spec.format);
  const sampler = getMipBlitSampler(device);
  for (let mip = ONE; mip < spec.mipLevelCount; mip += ONE) {
    encodeBlitMipLevel(device, enc, { tex: spec.tex, pipe, sampler, mip, layer: spec.layer });
  }
};

export const generateGpuBlitMipmaps = (
  device: WebGpuDeviceLike,
  tex: WebGpuTextureLike,
  spec: Readonly<{ format: WebGpuTextureFormat; mipLevelCount: number; layer: number }>,
): void => {
  if (spec.mipLevelCount <= ONE || !canGpuBlitMipmaps(spec.format)) {
    return;
  }
  const enc = device.createCommandEncoder();
  encodeGpuMipChain(device, enc, { ...spec, tex });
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

/** @hime5 effect-three.renderer.webgpu-mip-blit.screen-copy */
const SCREEN_COPY = dataTexture({
  id: "viewport-copy",
  magFilter: "nearest",
  minFilter: "linear-mipmap-linear",
});

/** @hime5 effect-three.renderer.webgpu-mip-blit.resolved-texture */
interface ResolvedTexture {
  readonly texture: WebGpuTextureLike;
  readonly descOpt: Option.Option<TextureDescriptor>;
}

const resolveViewportTexTarget = (
  tracker: UserTexLookupHost,
  raw: unknown,
): Option.Option<ResolvedTexture> =>
  viewportKindOf(raw).pipe(
    Option.flatMap((kind) => tracker.getViewportTexture(kind)),
    Option.map((texture) => ({ texture, descOpt: Option.some(SCREEN_COPY) })),
  );

const resolveUnwrappedTexture = (
  tracker: UserTexLookupHost,
  unwrapped: unknown,
  kind: UserTextureKind,
): ResolvedTexture => {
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
): ResolvedTexture =>
  resolveViewportTexTarget(tracker, raw).pipe(
    Option.getOrElse(() => resolveUnwrappedTexture(tracker, unwrapCubeRt(raw), kind)),
  );
