import { ONE, SIX, THREE, ZERO } from "@effect-three/numbers";
import { dataTexture } from "@effect-three/shading/textures";
import { Array as EffArray, Option, Predicate } from "effect";

import type {
  CubeRenderTargetHandle,
  RenderTargetHandle,
  TextureDescriptor,
  TextureInput,
} from "#/types.ts";

import { normalizeTextureInput } from "./backend-shared.ts";
import type { UserTextureKind } from "./material-shader-chunks.ts";
import type {
  CubeFaceWrite,
  ViewportTextureKind,
  WebGpuDeviceLike,
  WebGpuPipelineLike,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "./scene-types.ts";
import { wgslCopyShaders } from "./screen-copy-shaders.ts";
import { resolveGpuTextureFormat } from "./texture-formats.ts";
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

/** @hime5 effect-three.renderer.webgpu-mip-blit.blit-formats */
export const BLIT_FORMATS: ReadonlySet<WebGpuTextureFormat> = new Set<WebGpuTextureFormat>([
  "rgba8unorm",
  "rgba8unorm-srgb",
  "bgra8unorm",
  "rg8unorm",
  "r8unorm",
  "rgba16float",
  "rg16float",
  "r16float",
]);

/** @hime5 effect-three.renderer.webgpu-mip-blit.look */
interface BlitLook {
  readonly format: WebGpuTextureFormat;
  readonly isTurned: boolean;
}

const getMipBlitPipeline = (
  device: WebGpuDeviceLike,
  { format, isTurned }: BlitLook,
): WebGpuPipelineLike =>
  MIP_BLIT_PIPELINES.getOrInsertComputed(
    device,
    () => new Map<string, WebGpuPipelineLike>(),
  ).getOrInsertComputed(`${format}:${String(isTurned)}`, () => {
    const { vertex, fragment } = wgslCopyShaders(isTurned);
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

type CommandEncoder = ReturnType<WebGpuDeviceLike["createCommandEncoder"]>;

type TextureView = ReturnType<WebGpuTextureLike["createView"]>;

const encodeBlit = (
  device: WebGpuDeviceLike,
  enc: CommandEncoder,
  spec: Readonly<{ from: TextureView; to: TextureView; look: BlitLook }>,
): void => {
  const pipe = getMipBlitPipeline(device, spec.look);
  const bg = device.createBindGroup({
    layout: pipe.getBindGroupLayout(ZERO),
    entries: [
      { binding: ZERO, resource: { kind: "texture-view", view: spec.from } },
      { binding: ONE, resource: { kind: "sampler", sampler: getMipBlitSampler(device) } },
    ],
  });
  const pass = enc.beginRenderPass({
    colorView: spec.to,
    clearColor: [ZERO, ZERO, ZERO, ZERO],
    depthView: {},
  });
  pass.setPipeline(pipe);
  pass.setBindGroup(ZERO, bg);
  if (Predicate.isNotUndefined(pass.draw)) {
    pass.draw(THREE, ONE, ZERO, ZERO);
  }
  pass.end();
};

const levelView = (tex: WebGpuTextureLike, level: number, layer: number): TextureView =>
  tex.createView({
    dimension: "2d",
    baseMipLevel: level,
    mipLevelCount: ONE,
    baseArrayLayer: layer,
    arrayLayerCount: ONE,
  });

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
  const { tex, layer, format } = spec;
  for (let mip = ONE; mip < spec.mipLevelCount; mip += ONE) {
    encodeBlit(device, enc, {
      from: levelView(tex, mip - ONE, layer),
      to: levelView(tex, mip, layer),
      look: { format, isTurned: false },
    });
  }
};

export const generateGpuBlitMipmaps = (
  device: WebGpuDeviceLike,
  tex: WebGpuTextureLike,
  spec: Readonly<{ format: WebGpuTextureFormat; mipLevelCount: number; layer: number }>,
): void => {
  if (spec.mipLevelCount <= ONE || !BLIT_FORMATS.has(spec.format)) {
    return;
  }
  const enc = device.createCommandEncoder();
  encodeGpuMipChain(device, enc, { ...spec, tex });
  device.queue.submit([enc.finish()]);
};

/** @hime5 effect-three.renderer.webgpu-mip-blit.cube-host */
interface CubeFaceHost {
  readonly device: WebGpuDeviceLike;
  readonly tracker: Pick<UserTexLookupHost, "ensureRenderTarget" | "getTexture">;
}

const encodeCubeMips = (
  device: WebGpuDeviceLike,
  enc: CommandEncoder,
  cube: Omit<Parameters<typeof encodeGpuMipChain>[2], "layer">,
): void => {
  for (const layer of EffArray.range(ZERO, SIX - ONE)) {
    encodeGpuMipChain(device, enc, { ...cube, layer });
  }
};

export const writeGpuCubeFace = (
  { device, tracker }: CubeFaceHost,
  { texture }: CubeRenderTargetHandle,
  { source, face, level, isLast }: CubeFaceWrite,
): void => {
  const [drawn] = tracker.ensureRenderTarget(source).colorTextures;
  if (Predicate.isUndefined(drawn)) {
    return;
  }
  const format = resolveGpuTextureFormat(texture.format);
  const cube = tracker.getTexture(texture);
  const enc = device.createCommandEncoder();
  encodeBlit(device, enc, {
    from: levelView(drawn, ZERO, ZERO),
    to: levelView(cube, level, face),
    look: { format, isTurned: true },
  });
  if (isLast && texture.mipmaps) {
    encodeCubeMips(device, enc, { tex: cube, format, mipLevelCount: texture.mipLevelCount });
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
