import { CUBE_FACES, NOTHING, STEP, WHOLE } from "@effect-three/numbers";
import { Option, Predicate } from "effect";

import type { TextureDataArray, TextureLevel } from "#/types.ts";

import type { CanvasTextureSource } from "./contract.ts";
import { clampPositiveInt } from "./descriptors.ts";
import { MutableTextureCore } from "./handle-base.ts";
import type { MutableTextureHandle, TextureHandleOptions } from "./handle-base.ts";
import { mipLevelCount } from "./sampling.ts";

/** @hime5 effect-three.textures.cube-handles.texture-options */
export interface CubeTextureHandleOptions extends TextureHandleOptions {
  readonly size?: number;
  readonly faces?: readonly (TextureDataArray | undefined)[];
  readonly faceLevels?: readonly (readonly TextureLevel[])[];
  readonly mipLevelCount?: number;
  readonly isRenderTargetTexture?: boolean;
}

/** @hime5 effect-three.textures.cube-handles.texture-handle */
export interface CubeTextureHandle extends MutableTextureHandle {
  readonly kind: "cube";
  readonly isRenderTargetTexture: boolean;
  readonly faces: readonly (TextureDataArray | undefined)[];
  faceLevels: readonly (readonly TextureLevel[])[];
  mipLevelCount: number;
  readonly faceSources: ReadonlyMap<number, CanvasTextureSource>;
  setFaceSource: (faceIndex: number, source: CanvasTextureSource) => void;
  setFace: (faceIndex: number, data: TextureDataArray | undefined) => void;
}

const initCubeFaces = (
  source: readonly (TextureDataArray | undefined)[] | undefined,
): (TextureDataArray | undefined)[] => {
  const faces: (TextureDataArray | undefined)[] = [];
  for (let idx = 0; idx < CUBE_FACES; idx += STEP) {
    if (Predicate.isNotUndefined(source)) {
      faces.push(source[idx]);
    } else {
      faces.push(Option.getOrUndefined(Option.none()));
    }
  }
  return faces;
};

class CubeTextureCore extends MutableTextureCore<"cube"> implements CubeTextureHandle {
  public readonly isRenderTargetTexture: boolean;
  public faceLevels: readonly (readonly TextureLevel[])[];
  readonly #faces: (TextureDataArray | undefined)[];
  readonly #faceSources = new Map<number, CanvasTextureSource>();
  #mipCountOverride: number | undefined;

  public constructor(options: CubeTextureHandleOptions) {
    const dim = clampPositiveInt(options.size ?? options.width ?? WHOLE);
    super("cube", {
      ...options,
      width: clampPositiveInt(options.width ?? dim),
      height: clampPositiveInt(options.height ?? dim),
      depth: 6,
    });
    this.isRenderTargetTexture = options.isRenderTargetTexture ?? false;
    this.#faces = initCubeFaces(options.faces);
    this.faceLevels = options.faceLevels ?? [];
    this.#mipCountOverride = options.mipLevelCount;
  }

  public get faces(): readonly (TextureDataArray | undefined)[] {
    return this.#faces;
  }

  public get faceSources(): ReadonlyMap<number, CanvasTextureSource> {
    return this.#faceSources;
  }

  public setFaceSource(faceIndex: number, source: CanvasTextureSource): void {
    this.#faceSources.set(faceIndex, source);
    this.needsUpdate = true;
  }

  public get mipLevelCount(): number {
    if (Predicate.isNotUndefined(this.#mipCountOverride)) {
      return clampPositiveInt(this.#mipCountOverride);
    }
    if (!this.mipmaps) {
      return WHOLE;
    }
    return mipLevelCount(this.width, this.height);
  }

  public set mipLevelCount(val: number) {
    this.#mipCountOverride = clampPositiveInt(val);
  }

  public setFace(faceIndex: number, data: TextureDataArray | undefined): void {
    const idx = Math.trunc(faceIndex);
    if (idx >= NOTHING && idx < CUBE_FACES) {
      this.#faces[idx] = data;
      this.needsUpdate = true;
    }
  }
}

export const createCubeTextureHandle = (
  options: CubeTextureHandleOptions = {},
): CubeTextureHandle => new CubeTextureCore(options);

export const createCubeDepthTexture = (options: CubeTextureHandleOptions = {}): CubeTextureHandle =>
  new CubeTextureCore({
    format: "depth24plus",
    colorSpace: "no-color-space",
    minFilter: "nearest",
    magFilter: "nearest",
    mipmaps: false,
    isRenderTargetTexture: true,
    ...options,
  });

export const createCompressedCubeTexture = (
  options: CubeTextureHandleOptions = {},
): CubeTextureHandle =>
  new CubeTextureCore({ format: "bc7-rgba-unorm", mipmaps: false, ...options });
