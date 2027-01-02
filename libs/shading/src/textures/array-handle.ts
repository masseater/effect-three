import { NOTHING, WHOLE } from "@effect-three/numbers";
import { Predicate } from "effect";

import type { TextureDataArray } from "#/types.ts";

import { clampPositiveInt } from "./descriptors.ts";
import { MutableTextureCore } from "./handle-base.ts";
import type { MutableTextureHandle, TextureHandleOptions } from "./handle-base.ts";

/** @hime5 effect-three.textures.array-handle.options */
export interface DataArrayTextureOptions extends TextureHandleOptions {
  readonly layers?: number;
  readonly mipmapsAutoUpdate?: boolean;
  readonly onUpdate?: (() => void) | undefined;
}

/** @hime5 effect-three.textures.array-handle.handle */
export interface DataArrayTextureHandle extends MutableTextureHandle {
  readonly kind: "array";
  data: TextureDataArray | undefined;
  layers: number;
  dataReady: boolean;
  mipmapsAutoUpdate: boolean;
  onUpdate: (() => void) | undefined;
  readonly layerUpdates: ReadonlySet<number>;
  addLayerUpdate: (layerIndex: number) => void;
  clearLayerUpdates: () => void;
  triggerUpdate: () => void;
}

class DataArrayTextureCore extends MutableTextureCore<"array"> implements DataArrayTextureHandle {
  public mipmapsAutoUpdate: boolean;
  public onUpdate: (() => void) | undefined;
  readonly #layerUpdates = new Set<number>();

  public constructor(options: DataArrayTextureOptions) {
    super("array", {
      minFilter: "linear-mipmap-linear",
      magFilter: "linear",
      mipmaps: false,
      ...options,
      depth: clampPositiveInt(options.layers ?? options.depth ?? WHOLE),
    });
    this.mipmapsAutoUpdate = options.mipmapsAutoUpdate ?? true;
    this.onUpdate = options.onUpdate;
  }

  public get layers(): number {
    return this.depth;
  }

  public set layers(val: number) {
    this.depth = clampPositiveInt(val);
  }

  public get layerUpdates(): ReadonlySet<number> {
    return this.#layerUpdates;
  }

  public addLayerUpdate(layerIndex: number): void {
    const idx = Math.trunc(layerIndex);
    if (idx >= NOTHING && idx < this.depth) {
      this.#layerUpdates.add(idx);
    }
  }

  public clearLayerUpdates(): void {
    this.#layerUpdates.clear();
  }

  public triggerUpdate(): void {
    this.needsUpdate = false;
    if (Predicate.isNotUndefined(this.onUpdate)) {
      this.onUpdate();
    }
  }
}

export const createDataArrayTexture = (
  options: DataArrayTextureOptions = {},
): DataArrayTextureHandle => new DataArrayTextureCore(options);

export const createCompressedArrayTexture = (
  options: DataArrayTextureOptions = {},
): DataArrayTextureHandle =>
  new DataArrayTextureCore({ format: "bc7-rgba-unorm", mipmaps: false, ...options });
