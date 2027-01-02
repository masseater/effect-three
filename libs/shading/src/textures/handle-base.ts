import { NOTHING, STEP, WHOLE } from "@effect-three/numbers";
import { freshName } from "@effect-three/tsl/tsl";
import { Option, Predicate } from "effect";

import type {
  DepthFuncMode,
  Mat3,
  TextureColorSpace,
  TextureDataArray,
  TextureDescriptor,
  TextureFilterMode,
  TextureFormat,
  TextureKind,
  TextureLevel,
  TextureMapping,
  TextureWrapMode,
} from "#/types.ts";

import type { MutableVec2, PictureSource } from "./contract.ts";
import { clampPositiveInt, defaultFlipYForKind, defaultMappingForKind } from "./descriptors.ts";
import type { TextureOptions } from "./descriptors.ts";
import { pictureSize } from "./picture-size.ts";
import { uvMatrixOf } from "./uv-matrix.ts";

/** @hime5 effect-three.textures.handles.options */
export interface TextureHandleOptions extends Omit<TextureOptions, "data" | "compareFunction"> {
  readonly generateMipmaps?: boolean;
  readonly data?: TextureDataArray | undefined;
  readonly dataReady?: boolean;
  readonly compareFunction?: DepthFuncMode | undefined;
  readonly source?: PictureSource | undefined;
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
  mapping: TextureMapping;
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
  channel: number;
  levels: readonly TextureLevel[];
  offset: MutableVec2;
  repeat: MutableVec2;
  center: MutableVec2;
  rotation: number;
  matrixAutoUpdate: boolean;
  matrix: Mat3;
  readonly uvMatrix: Mat3;
  updateMatrix: () => void;
  needsUpdate: boolean;
  readonly version: number;
  readonly disposed: boolean;
  setSize: (width: number, height: number, depth?: number) => void;
  dispose: () => void;
  toDescriptor: () => TextureDescriptor;
}

/** @hime5 effect-three.textures.handles.data-texture */
export interface DataTextureHandle extends MutableTextureHandle {
  readonly kind: "data";
  data: TextureDataArray | undefined;
  dataReady: boolean;
}

/** @hime5 effect-three.textures.handles.compressed */
export interface CompressedTextureHandle extends MutableTextureHandle {
  readonly kind: "compressed";
}

/** @hime5 effect-three.textures.handles.storage */
export interface StorageTextureHandle extends MutableTextureHandle {
  readonly kind: "storage";
}

/** @hime5 effect-three.textures.handles.depth */
export interface DepthTextureHandle extends MutableTextureHandle {
  readonly kind: "depth";
  compareFunction: DepthFuncMode | undefined;
}

/** @hime5 effect-three.textures.handles.canvas */
export interface CanvasTextureHandle extends MutableTextureHandle {
  readonly kind: "canvas";
  source: PictureSource | undefined;
}

export class MutableTextureCore<TKind extends TextureKind> implements MutableTextureHandle {
  public readonly id: string;
  public readonly kind: TKind;
  public format: TextureFormat = "rgba8unorm";
  public colorSpace: TextureColorSpace = "no-color-space";
  public mapping: TextureMapping = "uv";
  public wrapS: TextureWrapMode = "clamp-to-edge";
  public wrapT: TextureWrapMode = "clamp-to-edge";
  public wrapR: TextureWrapMode = "clamp-to-edge";
  public minFilter: TextureFilterMode = "linear-mipmap-linear";
  public magFilter: TextureFilterMode = "linear";
  public mipmaps = true;
  public anisotropy = WHOLE;
  public flipY = false;
  public premultiplyAlpha = false;
  public channel = NOTHING;
  public offset: MutableVec2 = { x: 0, y: 0 };
  public repeat: MutableVec2 = { x: 1, y: 1 };
  public center: MutableVec2 = { x: 0, y: 0 };
  public rotation = NOTHING;
  public matrixAutoUpdate = true;
  public matrix: Mat3;
  public data: TextureDataArray | undefined;
  public levels: readonly TextureLevel[] = [];
  public dataReady = true;
  public compareFunction: DepthFuncMode | undefined;
  public source: PictureSource | undefined;

  #width: number;
  #height: number;
  #depth: number;
  #needsUpdate = false;
  #version = NOTHING;
  #disposed = false;

  public constructor(kind: TKind, options: TextureHandleOptions) {
    this.id = options.id ?? freshName(`${kind}-texture`);
    this.kind = kind;
    this.#width = clampPositiveInt(options.width ?? WHOLE);
    this.#height = clampPositiveInt(options.height ?? WHOLE);
    this.#depth = clampPositiveInt(options.depth ?? WHOLE);
    this.matrix = this.#applyPlacement(options);
    this.#applyFormat(kind, options);
    this.#applySampling(options);
    this.#applyPayloads(options);
  }

  #applyPlacement(options: TextureHandleOptions): Mat3 {
    this.channel = options.channel ?? NOTHING;
    this.offset = { x: 0, y: 0, ...options.offset };
    this.repeat = { x: 1, y: 1, ...options.repeat };
    this.center = { x: 0, y: 0, ...options.center };
    this.rotation = options.rotation ?? NOTHING;
    return uvMatrixOf(this);
  }

  #applyFormat(kind: TextureKind, options: TextureHandleOptions): void {
    this.format = options.format ?? "rgba8unorm";
    this.colorSpace = options.colorSpace ?? "no-color-space";
    this.mapping = options.mapping ?? defaultMappingForKind(kind);
    this.flipY = options.flipY ?? defaultFlipYForKind(kind);
    this.premultiplyAlpha = options.premultiplyAlpha ?? false;
    this.anisotropy = Math.max(WHOLE, options.anisotropy ?? WHOLE);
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
    this.levels = options.levels ?? [];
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
      this.#version += STEP;
    }
  }

  public get version(): number {
    return this.#version;
  }

  public get uvMatrix(): Mat3 {
    if (this.matrixAutoUpdate) {
      this.updateMatrix();
    }
    return this.matrix;
  }

  public updateMatrix(): void {
    this.matrix = uvMatrixOf(this);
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
      mapping: this.mapping,
      wrapS: this.wrapS,
      wrapT: this.wrapT,
      wrapR: this.wrapR,
      minFilter: this.minFilter,
      magFilter: this.magFilter,
      mipmaps: this.mipmaps,
      anisotropy: Math.max(WHOLE, this.anisotropy),
      data: Option.fromUndefinedOr(this.data),
      levels: this.levels,
      compareFunction: Option.fromUndefinedOr(this.compareFunction),
      flipY: this.flipY,
      premultiplyAlpha: this.premultiplyAlpha,
      channel: this.channel,
      uvMatrix: this.uvMatrix,
    };
  }
}

const resolveCanvasExtent = (
  explicit: number | undefined,
  source: PictureSource | undefined,
  axis: "width" | "height",
): number => {
  if (Predicate.isNotUndefined(explicit)) {
    return clampPositiveInt(explicit);
  }
  if (Predicate.isNotUndefined(source)) {
    return clampPositiveInt(pictureSize(source)[axis]);
  }
  return WHOLE;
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

export const createCompressedTexture = (
  options: TextureHandleOptions = {},
): CompressedTextureHandle =>
  new MutableTextureCore("compressed", { format: "bc7-rgba-unorm", mipmaps: false, ...options });
