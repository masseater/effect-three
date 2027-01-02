import { NOTHING, TWICE, WHOLE } from "@effect-three/numbers";
import { depthTexture } from "@effect-three/shading/textures";
import { Option, Predicate } from "effect";

import type { CubeRenderTargetHandle } from "#/renderer/contract.ts";
import type {
  MrtAttachmentBlendMode,
  MrtAttachmentSpec,
  RenderTargetCubeFace,
  RenderTargetDescriptor,
  RenderTargetHandle,
  RenderTargetPlace,
  RenderTargetSlice,
  TextureDescriptor,
} from "#/types.ts";

import { createRenderTarget } from "./targets.ts";

/** @hime5 effect-three.renderer.target-slices.undivided */
const UNDIVIDED: RenderTargetPlace = { layer: 0, level: 0 };

const levelExtent = (extent: number, level: number): number =>
  Math.max(WHOLE, Math.floor(extent / TWICE ** level));

export const targetPlace = ({ slice }: RenderTargetHandle): RenderTargetPlace => slice ?? UNDIVIDED;

export const targetOwner = (target: RenderTargetHandle): RenderTargetHandle => {
  if (Predicate.isUndefined(target.slice)) {
    return target;
  }
  return target.slice.owner;
};

type TargetRole = Pick<RenderTargetHandle, "cubeFace" | "slice">;

class SlicedTarget implements RenderTargetHandle {
  public readonly slice: RenderTargetSlice | undefined;
  public readonly cubeFace: RenderTargetCubeFace | undefined;
  readonly #owner: RenderTargetHandle;

  public constructor(owner: RenderTargetHandle, { slice, cubeFace }: TargetRole) {
    this.slice = slice;
    this.cubeFace = cubeFace;
    this.#owner = owner;
  }

  public get id(): string {
    return this.#owner.id;
  }
  public get width(): number {
    return levelExtent(this.#owner.width, targetPlace(this).level);
  }
  public get height(): number {
    return levelExtent(this.#owner.height, targetPlace(this).level);
  }
  public get depth(): number {
    return this.#owner.depth ?? WHOLE;
  }
  public get format(): RenderTargetHandle["format"] {
    return this.#owner.format;
  }
  public get colorCount(): number {
    return this.#owner.colorCount;
  }
  public get hasDepth(): boolean {
    return this.#owner.hasDepth;
  }
  public get colorSpace(): RenderTargetHandle["colorSpace"] {
    return this.#owner.colorSpace;
  }
  public get samples(): number {
    return this.#owner.samples;
  }
  public get attachments(): readonly MrtAttachmentSpec[] {
    return this.#owner.attachments;
  }
  public get texture(): TextureDescriptor {
    return this.#owner.texture;
  }
  public get depthTexture(): Option.Option<TextureDescriptor> {
    return this.#owner.depthTexture;
  }
  public get shape(): NonNullable<RenderTargetHandle["shape"]> {
    return this.#owner.shape ?? "flat";
  }
  public get mipmapsAutoUpdate(): boolean {
    return this.#owner.mipmapsAutoUpdate ?? true;
  }
  public get version(): number {
    return this.#owner.version;
  }
  public get disposed(): boolean {
    return this.#owner.disposed;
  }

  public setSamples(samples: number): void {
    this.#owner.setSamples(samples);
  }
  public setSize(width: number, height: number, depth?: number): void {
    this.#owner.setSize(width, height, depth);
  }
  public getAttachment(name: string): Option.Option<TextureDescriptor> {
    return this.#owner.getAttachment(name);
  }
  public setAttachmentBlendMode(name: string, mode: MrtAttachmentBlendMode): void {
    this.#owner.setAttachmentBlendMode(name, mode);
  }
  public addAttachment(spec: MrtAttachmentSpec): void {
    this.#owner.addAttachment(spec);
  }
  public dispose(): void {
    this.#owner.dispose();
  }
  public toDescriptor(): RenderTargetDescriptor {
    return this.#owner.toDescriptor();
  }
}

/** @hime5 effect-three.renderer.target-slices.opened-faces */
const OPENED_FACES = new WeakMap<CubeRenderTargetHandle, Map<string, RenderTargetHandle>>();

export const faceDepth = ({
  depthTexture: kept,
  hasDepth,
}: Pick<CubeRenderTargetHandle, "depthTexture" | "hasDepth">): Pick<
  NonNullable<Parameters<typeof createRenderTarget>[0]>,
  "depthTexture" | "hasDepth"
> => {
  if (Option.isNone(kept)) {
    return { hasDepth };
  }
  const { format, width, height } = kept.value;
  return { depthTexture: depthTexture({ format, width, height }) };
};

const openCubeFace = ({ cube, layer, level }: RenderTargetCubeFace): RenderTargetHandle => {
  const { format, samples } = cube;
  const extent = levelExtent(cube.size, level);
  cube.setSize(cube.size);
  const faces = OPENED_FACES.getOrInsertComputed(cube, () => new Map<string, RenderTargetHandle>());
  const face = faces.getOrInsertComputed(`${String(layer)}:${String(level)}`, () =>
    createRenderTarget({ width: extent, height: extent, format, samples, ...faceDepth(cube) }),
  );
  face.setSize(extent, extent);
  return new SlicedTarget(face, { cubeFace: { cube, layer, level } });
};

export const sliceRenderTarget = (
  target: RenderTargetHandle | CubeRenderTargetHandle,
  place: Partial<RenderTargetPlace>,
): RenderTargetHandle => {
  const { layer = NOTHING, level = NOTHING } = place;
  if ("isCube" in target) {
    return openCubeFace({ cube: target, layer, level });
  }
  const owner = targetOwner(target);
  return new SlicedTarget(owner, { slice: { owner, layer, level } });
};
