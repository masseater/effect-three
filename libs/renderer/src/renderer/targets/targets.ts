import { NOTHING, STEP, WHOLE, X_OFFSET } from "@effect-three/numbers";
import {
  depthTexture,
  renderTarget,
  storedTexels,
  texelFormat,
  texture2D,
} from "@effect-three/shading/textures";
import { freshName } from "@effect-three/tsl/tsl";
import { Number as EffNumber, Option, Predicate } from "effect";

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
  TextureDataArray,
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

const makeAttachmentTexture = (
  spec: Readonly<{
    id: string;
    width: number;
    height: number;
    format: TextureFormat;
    filter: TextureFilterMode;
    wrapS: TextureWrapMode;
    wrapT: TextureWrapMode;
    mipmaps: boolean;
    anisotropy: number;
  }>,
): TextureDescriptor =>
  texture2D({
    id: spec.id,
    width: spec.width,
    height: spec.height,
    format: spec.format,
    minFilter: spec.filter,
    magFilter: spec.filter,
    wrapS: spec.wrapS,
    wrapT: spec.wrapT,
    mipmaps: spec.mipmaps,
    anisotropy: spec.anisotropy,
  });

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

/** @hime5 effect-three.renderer.targets.sampler-opts */
interface TargetSamplerOpts {
  readonly wrapS: TextureWrapMode;
  readonly wrapT: TextureWrapMode;
  readonly mipmaps: boolean;
  readonly anisotropy: number;
}

const resolveTargetSamplerOpts = (options: RenderTargetHandleOptions): TargetSamplerOpts => ({
  wrapS: options.wrapS ?? DEFAULT_WRAP,
  wrapT: options.wrapT ?? DEFAULT_WRAP,
  mipmaps: options.mipmaps ?? false,
  anisotropy: Math.max(WHOLE, options.anisotropy ?? WHOLE),
});

class RenderTargetCore implements RenderTargetHandle {
  public readonly id: string;
  public readonly format: TextureFormat;
  public readonly colorSpace: RenderTargetHandle["colorSpace"];
  public readonly samples: number;
  readonly #attachments: MrtAttachmentSpec[];
  readonly #sampling: TargetSamplerOpts;
  #width: number;
  #height: number;
  #depthTex: Option.Option<TextureDescriptor>;
  #version = NOTHING;
  #disposed = false;

  public constructor(options: RenderTargetHandleOptions) {
    this.id = options.id ?? freshName("render-target");
    this.#width = positiveInt(options.width ?? WHOLE);
    this.#height = positiveInt(options.height ?? WHOLE);
    this.format = options.format ?? "rgba8unorm";
    this.colorSpace = options.colorSpace ?? "no-color-space";
    this.samples = positiveInt(options.samples ?? WHOLE);
    this.#sampling = resolveTargetSamplerOpts(options);
    this.#attachments = buildInitialAttachments(
      options,
      this.format,
      Math.max(NOTHING, options.colorCount ?? WHOLE),
    );
    this.#depthTex = resolveInitialDepth(options, {
      id: this.id,
      width: this.#width,
      height: this.#height,
    });
  }

  public get width(): number {
    return this.#width;
  }

  public get height(): number {
    return this.#height;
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
        width: this.#width,
        height: this.#height,
        format: this.format,
        filter: DEFAULT_FILTER,
        ...this.#sampling,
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
      width: this.#width,
      height: this.#height,
      format: spec.format,
      filter: spec.filter ?? DEFAULT_FILTER,
      ...this.#sampling,
    });
  }

  public setSize(width: number, height: number): void {
    const nextW = positiveInt(width);
    const nextH = positiveInt(height);
    if (nextW === this.#width && nextH === this.#height) {
      return;
    }
    this.#width = nextW;
    this.#height = nextH;
    if (Option.isSome(this.#depthTex)) {
      this.#depthTex = Option.some({ ...this.#depthTex.value, width: nextW, height: nextH });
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
      width: this.#width,
      height: this.#height,
      samples: this.samples,
      colorCount: this.#attachments.length,
      format: this.format,
      hasDepth: this.hasDepth,
    });
  }
}

export const createRenderTarget = (options: RenderTargetHandleOptions = {}): RenderTargetHandle =>
  new RenderTargetCore(options);

/** @hime5 effect-three.renderer.targets.headless-stored-tex */
export interface HeadlessStoredTex {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly format: TextureFormat;
  readonly bpp: number;
  readonly getMip: (mip: number) => Uint8Array | undefined;
  readonly ensureMip: (mip: number, byteLen: number) => Uint8Array;
  readonly getCubeFaces: () => readonly (TextureDataArray | undefined)[];
  readonly setCubeFace: (faceIdx: number, data: TextureDataArray) => void;
}

/** @hime5 effect-three.renderer.targets.cube-face-count */
const CUBE_FACE_COUNT = 6;

const initMip0Bytes = (
  desc: ReturnType<typeof normalizeTextureInput>,
  byteLen: number,
): Uint8Array => {
  const mip0 = new Uint8Array(byteLen);
  if (Option.isSome(desc.data)) {
    const raw = storedTexels(desc.format, desc.data.value);
    const rawBytes = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
    mip0.set(rawBytes.subarray(NOTHING, Math.min(rawBytes.byteLength, mip0.byteLength)));
  }
  return mip0;
};

const initCubeFaceList = (input: TextureInput): (TextureDataArray | undefined)[] => {
  const faces: (TextureDataArray | undefined)[] = [];
  if (isTextureHandle(input) && "faces" in input) {
    for (let idx = 0; idx < CUBE_FACE_COUNT; idx += STEP) {
      const face = input.faces[idx];
      if (Predicate.isUndefined(face)) {
        faces.push(face);
      } else {
        faces.push(storedTexels(input.format, face));
      }
    }
  }
  return faces;
};

export const buildHeadlessStoredTex = (
  input: TextureInput,
  bppForFormat: (fmt: TextureFormat) => number,
): HeadlessStoredTex => {
  const desc = normalizeTextureInput(input);
  const width = Math.max(WHOLE, Math.trunc(desc.width));
  const height = Math.max(WHOLE, Math.trunc(desc.height));
  const depth = Math.max(WHOLE, Math.trunc(desc.depth));
  const bpp = bppForFormat(desc.format);
  const mips = new Map<number, Uint8Array>([
    [NOTHING, initMip0Bytes(desc, width * height * depth * bpp)],
  ]);
  const cubeFaces = initCubeFaceList(input);
  return {
    width,
    height,
    depth,
    format: texelFormat(desc.format).stored,
    bpp,
    getMip: (mip: number): Uint8Array | undefined => mips.get(mip),
    ensureMip: (mip: number, byteLen: number): Uint8Array =>
      mips.getOrInsertComputed(mip, () => new Uint8Array(byteLen)),
    getCubeFaces: (): readonly (TextureDataArray | undefined)[] => cubeFaces,
    setCubeFace: (faceIdx: number, data: TextureDataArray): void => {
      cubeFaces[faceIdx] = storedTexels(desc.format, data);
    },
  };
};

export const resolveHeadlessQuadBounds = (
  dims: Readonly<{ width: number; height: number }>,
  viewport: Option.Option<Readonly<{ x: number; y: number; width: number; height: number }>>,
): Readonly<{
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  vpW: number;
  vpH: number;
}> => {
  if (Option.isSome(viewport)) {
    const vp = viewport.value;
    const minX = EffNumber.clamp(Math.floor(vp.x), { minimum: 0, maximum: dims.width });
    const minY = EffNumber.clamp(Math.floor(vp.y), { minimum: 0, maximum: dims.height });
    const maxX = EffNumber.clamp(Math.ceil(vp.x + vp.width), {
      minimum: minX,
      maximum: dims.width,
    });
    const maxY = EffNumber.clamp(Math.ceil(vp.y + vp.height), {
      minimum: minY,
      maximum: dims.height,
    });
    return {
      minX,
      minY,
      maxX,
      maxY,
      vpW: Math.max(WHOLE, vp.width),
      vpH: Math.max(WHOLE, vp.height),
    };
  }
  return {
    minX: 0,
    minY: 0,
    maxX: dims.width,
    maxY: dims.height,
    vpW: dims.width,
    vpH: dims.height,
  };
};

const isRawTexInputObj = Predicate.compose(
  Predicate.isObjectKeyword,
  (raw): raw is TextureInput =>
    "toDescriptor" in raw || ("id" in raw && "kind" in raw && "format" in raw),
);

export const extractSampleableFromRawTex = (
  raw: unknown,
): Option.Option<
  Readonly<{
    width: number;
    height: number;
    depth: number;
    format: TextureFormat;
    rawData?: TextureDataArray;
    cubeFaces?: readonly (TextureDataArray | undefined)[];
  }>
> => {
  if (!isRawTexInputObj(raw) || !isTextureHandle(raw)) {
    return Option.none();
  }
  const desc = raw.toDescriptor();
  if ("faces" in raw) {
    return Option.some({
      width: desc.width,
      height: desc.height,
      depth: CUBE_FACE_COUNT,
      format: desc.format,
      cubeFaces: raw.faces,
    });
  }
  if (Option.isSome(desc.data)) {
    return Option.some({
      width: desc.width,
      height: desc.height,
      depth: desc.depth,
      format: desc.format,
      rawData: desc.data.value,
    });
  }
  return Option.some({
    width: desc.width,
    height: desc.height,
    depth: desc.depth,
    format: desc.format,
  });
};

export const sampleHeadlessTexSize = (
  tex: Readonly<{ width: number; height: number }> | undefined,
): readonly number[] => {
  if (Predicate.isUndefined(tex)) {
    return [WHOLE, WHOLE];
  }
  return [tex.width, tex.height];
};

export const compareSampledDepth = (refVal: number, stored: number): readonly number[] => {
  if (refVal <= stored) {
    return [WHOLE];
  }
  return [NOTHING];
};
