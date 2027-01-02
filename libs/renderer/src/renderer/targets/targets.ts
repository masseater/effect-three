import { NOTHING, STEP, WHOLE, X_OFFSET } from "@effect-three/numbers";
import {
  data3DTexture,
  dataArrayTexture,
  depthTexture,
  renderTarget,
  texture2D,
} from "@effect-three/shading/textures";
import { freshName } from "@effect-three/tsl/tsl";
import { Equal, Option, Predicate, String as EffString } from "effect";

import type {
  LightDescriptor,
  LightInput,
  MaterialDescriptor,
  MaterialInput,
  MrtAttachmentBlendMode,
  MrtAttachmentSpec,
  RenderTargetDescriptor,
  RenderTargetHandle,
  RenderTargetHandleOptions,
  RenderTargetShape,
  TextureDescriptor,
  TextureFilterMode,
  TextureFormat,
  TextureHandleLike,
  TextureInput,
  TextureWrapMode,
} from "#/types.ts";

import { screenDepthFormat } from "./texture-formats.ts";

/** @hime5 effect-three.renderer.targets.default-filter */
const DEFAULT_FILTER: TextureFilterMode = "linear";

/** @hime5 effect-three.renderer.targets.default-wrap */
const DEFAULT_WRAP: TextureWrapMode = "clamp-to-edge";

/** @hime5 effect-three.renderer.targets.dispose-listeners */
const RENDER_TARGET_DISPOSE_LISTENERS = new WeakMap<RenderTargetHandle, Set<() => void>>();

export const registerRenderTargetDisposeListener = (
  target: RenderTargetHandle,
  listener: () => void,
): RenderTargetHandle => {
  if (target.disposed) {
    listener();
    return target;
  }
  const existing = RENDER_TARGET_DISPOSE_LISTENERS.get(target);
  if (Predicate.isNotUndefined(existing)) {
    existing.add(listener);
    return target;
  }
  RENDER_TARGET_DISPOSE_LISTENERS.set(target, new Set([listener]));
  return target;
};

const notifyRenderTargetDispose = (target: RenderTargetHandle): RenderTargetHandle => {
  const listeners = RENDER_TARGET_DISPOSE_LISTENERS.get(target);
  if (Predicate.isUndefined(listeners)) {
    return target;
  }
  RENDER_TARGET_DISPOSE_LISTENERS.delete(target);
  for (const listener of listeners) {
    listener();
  }
  return target;
};

const positiveInt = (val: number): number => Math.max(WHOLE, Math.trunc(val));

export const isTextureHandle = (input: TextureInput): input is TextureHandleLike =>
  "toDescriptor" in input && Predicate.isFunction(input.toDescriptor);

export const normalizeTextureInput = (input: TextureInput): TextureDescriptor => {
  if (isTextureHandle(input)) {
    return input.toDescriptor();
  }
  return input;
};

export const normalizeMaterialInput = (input: MaterialInput): MaterialDescriptor => {
  if ("toDescriptor" in input) {
    return input.toDescriptor();
  }
  return input;
};

export const quadMaterialFor = (
  target: RenderTargetHandle | null,
  input: MaterialInput,
): MaterialDescriptor => {
  const material = normalizeMaterialInput(input);
  if (Predicate.isNull(target)) {
    return material;
  }
  return { ...material, toneMapped: false };
};

export const normalizeLightInput = (input: LightInput): LightDescriptor => {
  if ("toDescriptor" in input) {
    return input.toDescriptor();
  }
  return input;
};

/** @hime5 effect-three.renderer.targets.sampler-opts */
interface TargetSamplerOpts {
  readonly wrapS: TextureWrapMode;
  readonly wrapT: TextureWrapMode;
  readonly magFilter: Option.Option<TextureFilterMode>;
  readonly mipmaps: boolean;
  readonly anisotropy: number;
}

/** @hime5 effect-three.renderer.targets.shaped-textures */
const TARGET_TEXTURES = {
  flat: texture2D,
  array: dataArrayTexture,
  volume: data3DTexture,
} as const;

const magnifyingFilter = (minFilter: TextureFilterMode): TextureFilterMode => {
  if (EffString.startsWith("nearest")(minFilter)) {
    return "nearest";
  }
  return DEFAULT_FILTER;
};

const makeAttachmentTexture = (
  spec: Readonly<{
    id: string;
    width: number;
    height: number;
    format: TextureFormat;
    depth: number;
    shape: RenderTargetShape;
    filter: TextureFilterMode;
    sampling: TargetSamplerOpts;
  }>,
): TextureDescriptor => {
  const { id, width, height, depth, format, filter, shape } = spec;
  const { magFilter, ...sampling } = spec.sampling;
  return TARGET_TEXTURES[shape]({
    ...sampling,
    id,
    width,
    height,
    depth,
    format,
    minFilter: filter,
    magFilter: Option.getOrElse(magFilter, () => magnifyingFilter(filter)),
  });
};

const copyAttachments = (list: readonly MrtAttachmentSpec[]): MrtAttachmentSpec[] => {
  const copied: MrtAttachmentSpec[] = [];
  for (const item of list) {
    copied.push({ ...item });
  }
  return copied;
};

const buildInitialAttachments = (
  options: RenderTargetHandleOptions,
  format: TextureFormat,
  colorCount: number,
): MrtAttachmentSpec[] => {
  if (Predicate.isNotUndefined(options.attachments)) {
    return copyAttachments(options.attachments);
  }
  const out: MrtAttachmentSpec[] = [];
  for (let idx = 0; idx < colorCount; idx += STEP) {
    let name = `color${String(idx)}`;
    if (idx === NOTHING) {
      name = "output";
    }
    out.push({ name, format, filter: options.minFilter ?? DEFAULT_FILTER, blendMode: "material" });
  }
  return out;
};

const resolveInitialDepth = (
  options: RenderTargetHandleOptions,
  dims: Readonly<{ width: number; height: number; id: string }>,
): Option.Option<TextureDescriptor> => {
  if (Predicate.isNotUndefined(options.depthTexture)) {
    return Option.some(normalizeTextureInput(options.depthTexture));
  }
  const hasDepth =
    options.stencilBuffer === true || (options.hasDepth ?? options.depthBuffer ?? true);
  if (!hasDepth) {
    return Option.none();
  }
  return Option.some(
    depthTexture({
      id: `${dims.id}-depth`,
      width: dims.width,
      height: dims.height,
      format: screenDepthFormat(options.stencilBuffer),
    }),
  );
};

type TargetExtent = Pick<RenderTargetDescriptor, "depth" | "height" | "width">;

const resolveExtent = ({
  width = WHOLE,
  height = WHOLE,
  depth = WHOLE,
}: Partial<TargetExtent>): TargetExtent => ({
  width: positiveInt(width),
  height: positiveInt(height),
  depth: positiveInt(depth),
});

const resolveTargetSamplerOpts = (options: RenderTargetHandleOptions): TargetSamplerOpts => ({
  wrapS: options.wrapS ?? DEFAULT_WRAP,
  wrapT: options.wrapT ?? DEFAULT_WRAP,
  magFilter: Option.fromUndefinedOr(options.magFilter),
  mipmaps: (options.mipmaps ?? false) && options.shape !== "volume",
  anisotropy: Math.max(WHOLE, options.anisotropy ?? WHOLE),
});

class RenderTargetCore implements RenderTargetHandle {
  public readonly id: string;
  public readonly format: TextureFormat;
  public readonly colorSpace: RenderTargetHandle["colorSpace"];
  public readonly shape: RenderTargetShape;
  public readonly mipmapsAutoUpdate: boolean;
  readonly #attachments: MrtAttachmentSpec[];
  readonly #sampling: TargetSamplerOpts;
  #extent: TargetExtent;
  #depthTex: Option.Option<TextureDescriptor>;
  #samples: number;
  #version = NOTHING;
  #disposed = false;

  public constructor(options: RenderTargetHandleOptions) {
    this.id = options.id ?? freshName("render-target");
    this.#extent = resolveExtent(options);
    this.shape = options.shape ?? "flat";
    this.mipmapsAutoUpdate = options.mipmapsAutoUpdate ?? true;
    this.format = options.format ?? "rgba8unorm";
    this.colorSpace = options.colorSpace ?? "no-color-space";
    this.#samples = positiveInt(options.samples ?? WHOLE);
    this.#sampling = resolveTargetSamplerOpts(options);
    this.#attachments = buildInitialAttachments(
      options,
      this.format,
      Math.max(NOTHING, options.colorCount ?? WHOLE),
    );
    this.#depthTex = resolveInitialDepth(options, { id: this.id, ...this.#extent });
  }

  public get width(): number {
    return this.#extent.width;
  }

  public get height(): number {
    return this.#extent.height;
  }

  public get depth(): number {
    return this.#extent.depth;
  }

  public get colorCount(): number {
    return this.#attachments.length;
  }

  public get hasDepth(): boolean {
    return Option.isSome(this.#depthTex);
  }

  public get attachments(): readonly MrtAttachmentSpec[] {
    return this.#attachments;
  }

  public get texture(): TextureDescriptor {
    const first = this.#attachments[X_OFFSET];
    if (Predicate.isUndefined(first)) {
      return makeAttachmentTexture({
        id: `${this.id}-color`,
        ...this.#extent,
        shape: this.shape,
        format: this.format,
        filter: DEFAULT_FILTER,
        sampling: this.#sampling,
      });
    }
    return this.#textureForAttachment(first);
  }

  public get depthTexture(): Option.Option<TextureDescriptor> {
    return this.#depthTex;
  }

  public get version(): number {
    return this.#version;
  }

  public get disposed(): boolean {
    return this.#disposed;
  }

  #textureForAttachment(spec: MrtAttachmentSpec): TextureDescriptor {
    return makeAttachmentTexture({
      id: `${this.id}-${spec.name}`,
      ...this.#extent,
      shape: this.shape,
      format: spec.format,
      filter: spec.filter ?? DEFAULT_FILTER,
      sampling: this.#sampling,
    });
  }

  public get samples(): number {
    return this.#samples;
  }

  public setSamples(samples: number): void {
    const next = positiveInt(samples);
    if (next !== this.#samples) {
      this.#samples = next;
      this.#version += STEP;
    }
  }

  public setSize(width: number, height: number, depth = this.#extent.depth): void {
    const next = resolveExtent({ width, height, depth });
    if (Equal.equals(next, this.#extent)) {
      return;
    }
    this.#extent = next;
    if (Option.isSome(this.#depthTex)) {
      const sized = { width: next.width, height: next.height };
      this.#depthTex = Option.some({ ...this.#depthTex.value, ...sized });
    }
    this.#version += STEP;
  }

  public getAttachment(name: string): Option.Option<TextureDescriptor> {
    if (name === "depth") {
      return this.#depthTex;
    }
    for (const item of this.#attachments) {
      if (item.name === name) {
        return Option.some(this.#textureForAttachment(item));
      }
    }
    return Option.none();
  }

  public setAttachmentBlendMode(name: string, mode: MrtAttachmentBlendMode): void {
    for (let idx = 0; idx < this.#attachments.length; idx += STEP) {
      const current = this.#attachments[idx];
      if (Predicate.isNotUndefined(current) && current.name === name) {
        this.#attachments[idx] = { ...current, blendMode: mode };
        this.#version += STEP;
      }
    }
  }

  public addAttachment(spec: MrtAttachmentSpec): void {
    for (let idx = 0; idx < this.#attachments.length; idx += STEP) {
      const current = this.#attachments[idx];
      if (Predicate.isNotUndefined(current) && current.name === spec.name) {
        this.#attachments[idx] = { ...spec };
        this.#version += STEP;
        return;
      }
    }
    this.#attachments.push({ ...spec });
    this.#version += STEP;
  }

  public dispose(): void {
    this.#disposed = true;
    this.#version += STEP;
    notifyRenderTargetDispose(this);
  }

  public toDescriptor(): RenderTargetDescriptor {
    return renderTarget({
      id: this.id,
      ...this.#extent,
      samples: this.samples,
      colorCount: this.#attachments.length,
      format: this.format,
      hasDepth: this.hasDepth,
      isArray: this.shape === "array",
      is3D: this.shape === "volume",
    });
  }
}

export const createRenderTarget = (options: RenderTargetHandleOptions = {}): RenderTargetHandle =>
  new RenderTargetCore(options);
