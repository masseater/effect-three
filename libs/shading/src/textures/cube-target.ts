import { CUBE_FACES, WHOLE } from "@effect-three/numbers";
import { freshName } from "@effect-three/tsl/tsl";
import { Option, Predicate } from "effect";

import type { RenderTargetDescriptor, TextureFormat } from "#/types.ts";

import { createCubeTextureHandle } from "./cube-handles.ts";
import type { CubeTextureHandle } from "./cube-handles.ts";
import { clampPositiveInt, renderTarget } from "./descriptors.ts";

/** @hime5 effect-three.textures.cube-target.options */
export interface CubeRenderTargetOptions {
  readonly id?: string;
  readonly size?: number;
  readonly format?: TextureFormat;
  readonly samples?: number;
  readonly hasDepth?: boolean;
  readonly mipmaps?: boolean;
  readonly mipmapsAutoUpdate?: boolean;
}

/** @hime5 effect-three.textures.cube-target.handle */
export interface CubeRenderTargetHandle {
  readonly id: string;
  readonly isCube: true;
  readonly texture: CubeTextureHandle;
  depthTexture: Option.Option<CubeTextureHandle>;
  size: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  format: TextureFormat;
  samples: number;
  hasDepth: boolean;
  mipmapsAutoUpdate: boolean;
  readonly disposed: boolean;
  setSize: (size: number) => void;
  dispose: () => void;
  toDescriptor: () => RenderTargetDescriptor;
}

const resolveCubeTargetOptions = (
  sizeOrOptions: number | CubeRenderTargetOptions | undefined,
  extra: CubeRenderTargetOptions | undefined,
): CubeRenderTargetOptions => {
  if (Predicate.isNumber(sizeOrOptions)) {
    return { ...extra, size: sizeOrOptions };
  }
  return { ...sizeOrOptions, ...extra };
};

class CubeRenderTargetCore implements CubeRenderTargetHandle {
  public readonly id: string;
  public readonly isCube = true as const;
  public readonly texture: CubeTextureHandle;
  public depthTexture: Option.Option<CubeTextureHandle> = Option.none();
  public readonly depth = CUBE_FACES;
  public hasDepth: boolean;
  public mipmapsAutoUpdate: boolean;

  #size: number;
  #samples: number;
  #disposed = false;

  public constructor(opts: CubeRenderTargetOptions) {
    this.id = opts.id ?? freshName("cube-target");
    this.#size = clampPositiveInt(opts.size ?? WHOLE);
    this.#samples = clampPositiveInt(opts.samples ?? WHOLE);
    this.hasDepth = opts.hasDepth ?? true;
    this.mipmapsAutoUpdate = opts.mipmapsAutoUpdate ?? true;
    this.texture = createCubeTextureHandle({
      id: `${this.id}-texture`,
      size: this.#size,
      format: opts.format ?? "rgba8unorm",
      mipmaps: opts.mipmaps ?? true,
      isRenderTargetTexture: true,
    });
  }

  public get size(): number {
    return this.#size;
  }

  public set size(val: number) {
    this.setSize(val);
  }

  public get width(): number {
    return this.#size;
  }

  public get height(): number {
    return this.#size;
  }

  public get format(): TextureFormat {
    return this.texture.format;
  }

  public set format(val: TextureFormat) {
    this.texture.format = val;
  }

  public get samples(): number {
    return this.#samples;
  }

  public set samples(val: number) {
    this.#samples = clampPositiveInt(val);
  }

  public get disposed(): boolean {
    return this.#disposed;
  }

  public setSize(size: number): void {
    const next = clampPositiveInt(size);
    this.#size = next;
    for (const held of [this.texture, ...Option.toArray(this.depthTexture)]) {
      if (held.width !== next) {
        held.setSize(next, next, CUBE_FACES);
      }
    }
  }

  public dispose(): void {
    this.#disposed = true;
    for (const held of [this.texture, ...Option.toArray(this.depthTexture)]) {
      held.dispose();
    }
  }

  public toDescriptor(): RenderTargetDescriptor {
    return renderTarget({
      id: this.id,
      width: this.#size,
      height: this.#size,
      depth: 6,
      samples: this.#samples,
      colorCount: 1,
      format: this.texture.format,
      hasDepth: this.hasDepth,
      isCube: true,
    });
  }
}

export const createCubeRenderTarget = (
  sizeOrOptions?: number | CubeRenderTargetOptions,
  extra?: CubeRenderTargetOptions,
): CubeRenderTargetHandle =>
  new CubeRenderTargetCore(resolveCubeTargetOptions(sizeOrOptions, extra));
