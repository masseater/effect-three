import { ONE, ZERO } from "@effect-three/core/numbers";
import { Option, Predicate } from "effect";

import type {
  CanvasTextureSource,
  DepthCompareMode,
  TextureColorSpace,
  TextureDataArray,
  TextureDescriptor,
  TextureFilterMode,
  TextureFormat,
  TextureKind,
  TextureWrapMode,
} from "#/types.ts";

import { clampPositiveInt, defaultFlipYForKind } from "./descriptors.ts";

/** @hime5 effect-three.textures.handles.options */
export interface TextureHandleOptions {
  readonly id?: string;
  readonly width?: number;
  readonly height?: number;
  readonly depth?: number;
  readonly format?: TextureFormat;
  readonly colorSpace?: TextureColorSpace;
  readonly wrapS?: TextureWrapMode;
  readonly wrapT?: TextureWrapMode;
  readonly wrapR?: TextureWrapMode;
  readonly minFilter?: TextureFilterMode;
  readonly magFilter?: TextureFilterMode;
  readonly mipmaps?: boolean;
  readonly generateMipmaps?: boolean;
  readonly anisotropy?: number;
  readonly data?: TextureDataArray | undefined;
  readonly dataReady?: boolean;
  readonly compareFunction?: DepthCompareMode | undefined;
  readonly flipY?: boolean;
  readonly premultiplyAlpha?: boolean;
  readonly source?: CanvasTextureSource | undefined;
}

/** @hime5 effect-three.textures.handles.base */
export interface MutableTextureHandle {
  readonly id: string;
  readonly kind: TextureKind;
  width: number;
  height: number;
  depth: number;
  format: TextureFormat;
  colorSpace: TextureColorSpace;
  wrapS: TextureWrapMode;
  wrapT: TextureWrapMode;
  wrapR: TextureWrapMode;
  minFilter: TextureFilterMode;
  magFilter: TextureFilterMode;
  mipmaps: boolean;
  generateMipmaps: boolean;
  anisotropy: number;
  flipY: boolean;
  premultiplyAlpha: boolean;
  needsUpdate: boolean;
  readonly version: number;
  readonly disposed: boolean;
  setSize: (width: number, height: number, depth?: number) => void;
  dispose: () => void;
  toDescriptor: () => TextureDescriptor;
}

/** @hime5 effect-three.textures.handles.data */
export interface DataTextureHandle extends MutableTextureHandle {
  readonly kind: "data";
  data: TextureDataArray | undefined;
  dataReady: boolean;
}

/** @hime5 effect-three.textures.handles.storage */
export interface StorageTextureHandle extends MutableTextureHandle {
  readonly kind: "storage";
}

/** @hime5 effect-three.textures.handles.depth */
export interface DepthTextureHandle extends MutableTextureHandle {
  readonly kind: "depth";
  compareFunction: DepthCompareMode | undefined;
}

/** @hime5 effect-three.textures.handles.canvas */
export interface CanvasTextureHandle extends MutableTextureHandle {
  readonly kind: "canvas";
  source: CanvasTextureSource | undefined;
}

export class MutableTextureCore<TKind extends TextureKind> implements MutableTextureHandle {
  public readonly id: string;
  public readonly kind: TKind;
  public format: TextureFormat = "rgba8unorm";
  public colorSpace: TextureColorSpace = "no-color-space";
  public wrapS: TextureWrapMode = "clamp-to-edge";
  public wrapT: TextureWrapMode = "clamp-to-edge";
  public wrapR: TextureWrapMode = "clamp-to-edge";
  public minFilter: TextureFilterMode = "linear-mipmap-linear";
  public magFilter: TextureFilterMode = "linear";
  public mipmaps = true;
  public anisotropy = ONE;
  public flipY = false;
  public premultiplyAlpha = false;
  public data: TextureDataArray | undefined;
  public dataReady = true;
  public compareFunction: DepthCompareMode | undefined;
  public source: CanvasTextureSource | undefined;

  #width: number;
  #height: number;
  #depth: number;
  #needsUpdate = false;
  #version = ZERO;
  #disposed = false;

  public constructor(kind: TKind, options: TextureHandleOptions) {
    this.id = options.id ?? `${kind}-texture`;
    this.kind = kind;
    this.#width = clampPositiveInt(options.width ?? ONE);
    this.#height = clampPositiveInt(options.height ?? ONE);
    this.#depth = clampPositiveInt(options.depth ?? ONE);
    this.#applyFormat(kind, options);
    this.#applySampling(options);
    this.#applyPayloads(options);
  }

  #applyFormat(kind: TextureKind, options: TextureHandleOptions): void {
    this.format = options.format ?? "rgba8unorm";
    this.colorSpace = options.colorSpace ?? "no-color-space";
    this.flipY = options.flipY ?? defaultFlipYForKind(kind);
    this.premultiplyAlpha = options.premultiplyAlpha ?? false;
    this.anisotropy = Math.max(ONE, options.anisotropy ?? ONE);
  }

  #applySampling(options: TextureHandleOptions): void {
    this.wrapS = options.wrapS ?? "clamp-to-edge";
    this.wrapT = options.wrapT ?? "clamp-to-edge";
    this.wrapR = options.wrapR ?? "clamp-to-edge";
    this.minFilter = options.minFilter ?? "linear-mipmap-linear";
    this.magFilter = options.magFilter ?? "linear";
    this.mipmaps = options.mipmaps ?? options.generateMipmaps ?? true;
  }

  #applyPayloads(options: TextureHandleOptions): void {
    this.data = options.data;
    this.dataReady = options.dataReady ?? true;
    this.compareFunction = options.compareFunction;
    this.source = options.source;
  }

  public get width(): number {
    return this.#width;
  }

  public set width(val: number) {
    this.#width = clampPositiveInt(val);
  }

  public get height(): number {
    return this.#height;
  }

  public set height(val: number) {
    this.#height = clampPositiveInt(val);
  }

  public get depth(): number {
    return this.#depth;
  }

  public set depth(val: number) {
    this.#depth = clampPositiveInt(val);
  }

  public get generateMipmaps(): boolean {
    return this.mipmaps;
  }

  public set generateMipmaps(val: boolean) {
    this.mipmaps = val;
  }

  public get needsUpdate(): boolean {
    return this.#needsUpdate;
  }

  public set needsUpdate(flag: boolean) {
    this.#needsUpdate = flag;
    if (flag) {
      this.#version += ONE;
    }
  }

  public get version(): number {
    return this.#version;
  }

  public get disposed(): boolean {
    return this.#disposed;
  }

  public setSize(width: number, height: number, depth?: number): void {
    this.#width = clampPositiveInt(width);
    this.#height = clampPositiveInt(height);
    if (Predicate.isNotUndefined(depth)) {
      this.#depth = clampPositiveInt(depth);
    }
    this.needsUpdate = true;
  }

  public dispose(): void {
    this.#disposed = true;
  }

  public toDescriptor(): TextureDescriptor {
    return {
      id: this.id,
      kind: this.kind,
      width: this.#width,
      height: this.#height,
      depth: this.#depth,
      format: this.format,
      colorSpace: this.colorSpace,
      wrapS: this.wrapS,
      wrapT: this.wrapT,
      wrapR: this.wrapR,
      minFilter: this.minFilter,
      magFilter: this.magFilter,
      mipmaps: this.mipmaps,
      anisotropy: Math.max(ONE, this.anisotropy),
      data: Option.fromUndefinedOr(this.data),
      compareFunction: Option.fromUndefinedOr(this.compareFunction),
      flipY: this.flipY,
      premultiplyAlpha: this.premultiplyAlpha,
    };
  }
}

const resolveCanvasExtent = (
  explicit: number | undefined,
  source: CanvasTextureSource | undefined,
  axis: "width" | "height",
): number => {
  if (Predicate.isNotUndefined(explicit)) {
    return clampPositiveInt(explicit);
  }
  if (Predicate.isNotUndefined(source)) {
    return clampPositiveInt(source[axis]);
  }
  return ONE;
};

export const createDataTextureHandle = (options: TextureHandleOptions = {}): DataTextureHandle =>
  new MutableTextureCore("data", {
    minFilter: "nearest",
    magFilter: "nearest",
    mipmaps: false,
    ...options,
  });

export const createStorageTexture = (options: TextureHandleOptions = {}): StorageTextureHandle =>
  new MutableTextureCore("storage", {
    format: "rgba16float",
    colorSpace: "no-color-space",
    minFilter: "linear",
    magFilter: "linear",
    mipmaps: false,
    ...options,
  });

export const createDepthTexture = (options: TextureHandleOptions = {}): DepthTextureHandle =>
  new MutableTextureCore("depth", {
    format: "depth24plus",
    colorSpace: "no-color-space",
    minFilter: "nearest",
    magFilter: "nearest",
    mipmaps: false,
    ...options,
  });

export const createCanvasTexture = (options: TextureHandleOptions = {}): CanvasTextureHandle =>
  new MutableTextureCore("canvas", {
    ...options,
    width: resolveCanvasExtent(options.width, options.source, "width"),
    height: resolveCanvasExtent(options.height, options.source, "height"),
  });
