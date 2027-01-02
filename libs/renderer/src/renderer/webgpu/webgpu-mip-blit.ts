import {
  CUBE_FACES,
  LONE_ITEM,
  NOTHING,
  STEP,
  TRIANGLE_CORNERS,
  WHOLE,
  X_OFFSET,
  Y_OFFSET,
} from "@effect-three/numbers";
import { dataTexture } from "@effect-three/shading/textures";
import { Array as EffArray, Option, Predicate } from "effect";

import type { CubeRenderTargetHandle } from "#/renderer/contract.ts";
import { wgslCopyShaders } from "#/renderer/material-program/index.ts";
import type { CopiedPart, CopyTurn } from "#/renderer/material-program/index.ts";
import type {
  CubeFaceWrite,
  WebGpuBindEntry,
  WebGpuDeviceLike,
  WebGpuPipelineLike,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "#/renderer/scene-input/index.ts";
import type { UserTextureKind } from "#/renderer/surface-nodes/index.ts";
import { normalizeTextureInput, resolveGpuTextureFormat } from "#/renderer/targets/index.ts";
import type { ViewportTextureKind } from "#/renderer/viewport-textures.ts";
import { viewportKindOf } from "#/renderer/viewport-textures.ts";
import type { RenderTargetHandle, TextureDescriptor, TextureInput } from "#/types.ts";

export { SPRITE_CENTER } from "#/renderer/scene-input/index.ts";
export { resolveGpuBlendFactor, resolveGpuTextureFormat } from "#/renderer/targets/index.ts";
export type {
  CameraState,
  Mat4,
  MaterialDescriptor,
  MrtAttachmentSpec,
  TextureDescriptor,
} from "#/types.ts";
export type {
  SceneDrawItem,
  WebGpuBindEntry,
  WebGpuBlendState,
  WebGpuColorTargetState,
  WebGpuTextureFormat,
  WebGpuTextureLike,
} from "#/renderer/scene-input/index.ts";

/** @hime5 effect-three.renderer.webgpu-mip-blit.tex-lookup-host */
interface UserTexLookupHost {
  readonly getViewportTexture: (kind: ViewportTextureKind) => Option.Option<WebGpuTextureLike>;
  readonly ensureRenderTarget: (rt: RenderTargetHandle) => Readonly<{
    colorTextures: readonly WebGpuTextureLike[];
    depthTexture: Option.Option<WebGpuTextureLike>;
  }>;
  readonly getTexture: (input: TextureInput) => WebGpuTextureLike;
  readonly getFallbackTexture: (kind: UserTextureKind) => WebGpuTextureLike;
}

/** @hime5 effect-three.renderer.webgpu-pack.blit-pipes */
const MIP_BLIT_PIPELINES = new WeakMap<WebGpuDeviceLike, Map<string, WebGpuPipelineLike>>();

/** @hime5 effect-three.renderer.webgpu-pack.blit-samplers */
const MIP_BLIT_SAMPLERS = new WeakMap<WebGpuDeviceLike, Map<string, object>>();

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
  readonly turn: CopyTurn;
  readonly part?: CopiedPart;
}

const writesDepth = (part: CopiedPart = "color"): boolean => part !== "color";

const writtenSurface = ({
  format,
  part,
}: BlitLook): Pick<
  Parameters<WebGpuDeviceLike["createRenderPipeline"]>[0],
  "depthFormat" | "depthWriteEnabled" | "hasDepth" | "targets"
> => {
  if (writesDepth(part)) {
    return { targets: [], depthWriteEnabled: true, hasDepth: true, depthFormat: format };
  }
  return { targets: [{ format }], depthWriteEnabled: false, hasDepth: false };
};

const getMipBlitPipeline = (device: WebGpuDeviceLike, look: BlitLook): WebGpuPipelineLike =>
  MIP_BLIT_PIPELINES.getOrInsertComputed(
    device,
    () => new Map<string, WebGpuPipelineLike>(),
  ).getOrInsertComputed(`${look.format}:${look.turn}:${look.part ?? ""}`, () => {
    const { vertex, fragment } = wgslCopyShaders(look.turn, look.part);
    return device.createRenderPipeline({
      vertModule: device.createShaderModule({ code: vertex }),
      fragModule: device.createShaderModule({ code: fragment }),
      vertexBuffers: [],
      cullMode: "none",
      depthCompare: "always",
      ...writtenSurface(look),
    });
  });

type SamplerSpec = NonNullable<Parameters<WebGpuDeviceLike["createSampler"]>[0]>;

const filterOf = (part: CopiedPart): NonNullable<SamplerSpec["magFilter"]> => {
  if (writesDepth(part)) {
    return "nearest";
  }
  return "linear";
};

const getMipBlitSampler = (
  device: WebGpuDeviceLike,
  { part = "color" }: Pick<BlitLook, "part">,
): object =>
  MIP_BLIT_SAMPLERS.getOrInsertComputed(
    device,
    () => new Map<string, object>(),
  ).getOrInsertComputed(part, () =>
    device.createSampler({
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge",
      magFilter: filterOf(part),
      minFilter: filterOf(part),
    }),
  );

const passSurface = (
  to: TextureView,
  { part }: BlitLook,
): Pick<
  Parameters<CommandEncoder["beginRenderPass"]>[0],
  "colorView" | "depthOnly" | "depthView"
> => {
  if (writesDepth(part)) {
    return { colorView: to, depthView: to, depthOnly: true };
  }
  return { colorView: to, depthView: {} };
};

type CommandEncoder = ReturnType<WebGpuDeviceLike["createCommandEncoder"]>;

type TextureView = ReturnType<WebGpuTextureLike["createView"]>;

const blitEntries = (
  device: WebGpuDeviceLike,
  from: TextureView,
  look: BlitLook,
): readonly WebGpuBindEntry[] => {
  const source: WebGpuBindEntry = { binding: 0, resource: { kind: "texture-view", view: from } };
  if (look.part === "depth-samples") {
    return [source];
  }
  const sampler = getMipBlitSampler(device, look);
  return [source, { binding: 1, resource: { kind: "sampler", sampler } }];
};

const encodeBlit = (
  device: WebGpuDeviceLike,
  enc: CommandEncoder,
  spec: Readonly<{ from: TextureView; to: TextureView; look: BlitLook }>,
): void => {
  const pipe = getMipBlitPipeline(device, spec.look);
  const bg = device.createBindGroup({
    layout: pipe.getBindGroupLayout(NOTHING),
    entries: blitEntries(device, spec.from, spec.look),
  });
  const pass = enc.beginRenderPass({
    ...passSurface(spec.to, spec.look),
    clearColor: [NOTHING, NOTHING, NOTHING, NOTHING],
  });
  pass.setPipeline(pipe);
  pass.setBindGroup(NOTHING, bg);
  if (Predicate.isNotUndefined(pass.draw)) {
    pass.draw(TRIANGLE_CORNERS, WHOLE, NOTHING, NOTHING);
  }
  pass.end();
};

export const levelView = (tex: WebGpuTextureLike, level: number, layer: number): TextureView =>
  tex.createView({
    dimension: "2d",
    baseMipLevel: level,
    mipLevelCount: 1,
    baseArrayLayer: layer,
    arrayLayerCount: 1,
  });

/** @hime5 effect-three.renderer.webgpu-mip-blit.settling-depth */
interface SettlingDepth {
  readonly sampled: Option.Option<Readonly<{ depth: Option.Option<WebGpuTextureLike> }>>;
  readonly depthTexture: Option.Option<WebGpuTextureLike>;
  readonly depthFormat: Option.Option<WebGpuTextureFormat>;
  readonly depthLayer: number;
}

export const settleGpuDepth = (
  device: WebGpuDeviceLike,
  enc: CommandEncoder,
  { sampled, depthTexture, depthFormat, depthLayer }: SettlingDepth,
): void => {
  const drawn = sampled.pipe(Option.flatMap(({ depth }) => depth));
  if (Option.isNone(drawn) || Option.isNone(depthTexture) || Option.isNone(depthFormat)) {
    return;
  }
  encodeBlit(device, enc, {
    from: drawn.value.createView({ dimension: "2d", aspect: "depth-only" }),
    to: levelView(depthTexture.value, NOTHING, depthLayer),
    look: { format: depthFormat.value, turn: "kept", part: "depth-samples" },
  });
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
  const { tex, layer, format } = spec;
  for (let mip = 1; mip < spec.mipLevelCount; mip += STEP) {
    encodeBlit(device, enc, {
      from: levelView(tex, mip - STEP, layer),
      to: levelView(tex, mip, layer),
      look: { format, turn: "kept" },
    });
  }
};

export const generateGpuBlitMipmaps = (
  device: WebGpuDeviceLike,
  tex: WebGpuTextureLike,
  spec: Readonly<{ format: WebGpuTextureFormat; mipLevelCount: number; layer: number }>,
): void => {
  if (spec.mipLevelCount <= LONE_ITEM || !BLIT_FORMATS.has(spec.format)) {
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
  for (const layer of EffArray.range(NOTHING, CUBE_FACES - STEP)) {
    encodeGpuMipChain(device, enc, { ...cube, layer });
  }
};

/** @hime5 effect-three.renderer.webgpu-mip-blit.opposite-sides */
const OPPOSITE_SIDES = new Map<number, number>([
  [X_OFFSET, Y_OFFSET],
  [Y_OFFSET, X_OFFSET],
]);

const storedFace = (
  face: number,
  isDirect: boolean,
): Readonly<{ layer: number; turn: CopyTurn }> => {
  if (!isDirect) {
    return { layer: face, turn: "turned" };
  }
  return { layer: OPPOSITE_SIDES.get(face) ?? face, turn: "mirrored" };
};

const encodeFace = (
  device: WebGpuDeviceLike,
  enc: CommandEncoder,
  spec: BlitLook &
    Readonly<{ drawn: WebGpuTextureLike; cube: WebGpuTextureLike; level: number; layer: number }>,
): void => {
  encodeBlit(device, enc, {
    from: levelView(spec.drawn, NOTHING, NOTHING),
    to: levelView(spec.cube, spec.level, spec.layer),
    look: spec,
  });
};

/** @hime5 effect-three.renderer.webgpu-mip-blit.face-copy */
interface FaceCopy {
  readonly cube: CubeRenderTargetHandle;
  readonly write: CubeFaceWrite;
}

const encodeFaceDepth = (
  { device, tracker }: CubeFaceHost,
  enc: CommandEncoder,
  {
    cube: { depthTexture: kept },
    write,
  }: Readonly<{ cube: CubeRenderTargetHandle; write: CubeFaceWrite }>,
): void => {
  const { depthTexture: drawn } = tracker.ensureRenderTarget(write.source);
  if (Option.isNone(kept) || Option.isNone(drawn) || write.level > NOTHING) {
    return;
  }
  const { layer, turn } = storedFace(write.face, write.isDirect ?? false);
  encodeBlit(device, enc, {
    from: drawn.value.createView({ dimension: "2d", aspect: "depth-only" }),
    to: levelView(tracker.getTexture(kept.value), NOTHING, layer),
    look: { format: resolveGpuTextureFormat(kept.value.format), turn, part: "depth" },
  });
};

const encodeFaceColor = (
  { device, tracker }: CubeFaceHost,
  enc: CommandEncoder,
  { cube: { texture }, write }: FaceCopy,
): void => {
  const { source, face, level, isLast, isDirect = false } = write;
  const [drawn] = tracker.ensureRenderTarget(source).colorTextures;
  if (Predicate.isUndefined(drawn)) {
    return;
  }
  const format = resolveGpuTextureFormat(texture.format);
  const tex = tracker.getTexture(texture);
  encodeFace(device, enc, { drawn, cube: tex, level, format, ...storedFace(face, isDirect) });
  if (isLast && texture.mipmaps) {
    encodeCubeMips(device, enc, { tex, format, mipLevelCount: texture.mipLevelCount });
  }
};

export const writeGpuCubeFace = (
  host: CubeFaceHost,
  cube: CubeRenderTargetHandle,
  write: CubeFaceWrite,
): void => {
  const enc = host.device.createCommandEncoder();
  encodeFaceColor(host, enc, { cube, write });
  encodeFaceDepth(host, enc, { cube, write });
  host.device.queue.submit([enc.finish()]);
};

const isRenderTargetHandleLike = Predicate.compose(
  Predicate.isObject,
  (val): val is RenderTargetHandle & typeof val =>
    "attachments" in val && "texture" in val && "setSize" in val,
);

const isTextureHandleProp = (val: Readonly<Record<string, unknown>>): boolean =>
  "toDescriptor" in val && Predicate.isFunction(val["toDescriptor"]);

const isTextureDescProps = (val: Readonly<Record<string, unknown>>): boolean =>
  "id" in val && "kind" in val && "format" in val && "width" in val && "height" in val;

const isTextureInputLike = Predicate.compose(
  Predicate.isObject,
  (val): val is TextureInput & typeof val => isTextureHandleProp(val) || isTextureDescProps(val),
);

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
    const first = tracker.ensureRenderTarget(unwrapped).colorTextures[X_OFFSET];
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
