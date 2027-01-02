import { BYTE_MAX, FOUR, ONE, SIX, TWO, ZERO } from "@effect-three/numbers";
import { levelLayout, storedTexels, texelFormat } from "@effect-three/shading/textures";
import { Array as EffArray, Option, Predicate } from "effect";

import type { TextureDataArray, TextureDescriptor, TextureInput, TextureLevel } from "#/types.ts";

import { isTextureHandle } from "./targets.ts";

/** @hime5 effect-three.renderer.texture-slices.slice */
export interface TextureSlice {
  readonly level: number;
  readonly layer: number;
  readonly width: number;
  readonly height: number;
  readonly data: TextureDataArray;
}

/** @hime5 effect-three.renderer.texture-slices.source */
export interface SliceSource {
  readonly desc: TextureDescriptor;
  readonly faces: readonly (readonly TextureLevel[])[];
}

const isDataReady = (input: TextureInput): boolean =>
  !(isTextureHandle(input) && "dataReady" in input && Predicate.isBoolean(input.dataReady)) ||
  input.dataReady;

const wholeLevels = (
  { width, height }: Pick<TextureDescriptor, "width" | "height">,
  data: TextureDataArray | undefined,
): readonly TextureLevel[] => {
  if (Predicate.isUndefined(data)) {
    return [];
  }
  return [{ width, height, data }];
};

const cubeLevels = (input: TextureInput): readonly (readonly TextureLevel[])[] => {
  if (!isTextureHandle(input) || input.kind !== "cube" || !("faces" in input)) {
    return [];
  }
  const { faces, faceLevels } = input;
  return EffArray.makeBy(SIX, (face) => faceLevels[face] ?? wholeLevels(input, faces[face]));
};

const plainLevels = (desc: TextureDescriptor): readonly TextureLevel[] => {
  if (EffArray.isReadonlyArrayNonEmpty(desc.levels)) {
    return desc.levels;
  }
  return wholeLevels(desc, Option.getOrUndefined(desc.data));
};

export const sliceSource = (desc: TextureDescriptor, input: TextureInput): SliceSource => {
  if (desc.kind === "cube") {
    return { desc, faces: cubeLevels(input) };
  }
  if (!isDataReady(input)) {
    return { desc, faces: [] };
  }
  return { desc, faces: [plainLevels(desc)] };
};

export const givenLevelCount = ({ faces }: SliceSource): number => {
  let count = ZERO;
  for (const levels of faces) {
    count = Math.max(count, levels.length);
  }
  return count;
};

export const hasGivenLevels = ({ desc, faces }: SliceSource): boolean =>
  EffArray.isReadonlyArrayNonEmpty(desc.levels) || givenLevelCount({ desc, faces }) > ONE;

const layersAt = (desc: TextureDescriptor, level: number): number => {
  if (desc.kind === "3d") {
    return Math.max(ONE, Math.floor(desc.depth / TWO ** level));
  }
  if (desc.kind === "array") {
    return Math.max(ONE, Math.trunc(desc.depth));
  }
  return ONE;
};

const layerLength = (desc: TextureDescriptor, { width, height, data }: TextureLevel): number => {
  const { bytesPerRow, rowsPerImage } = levelLayout(texelFormat(desc.format).stored, {
    width,
    height,
  });
  return (bytesPerRow * rowsPerImage) / data.BYTES_PER_ELEMENT;
};

const levelSlices = (
  desc: TextureDescriptor,
  { width, height, data }: TextureLevel,
  at: Readonly<{ level: number; face: number }>,
): readonly TextureSlice[] => {
  const stored = storedTexels(desc.format, data);
  const length = layerLength(desc, { width, height, data: stored });
  const slices: TextureSlice[] = [];
  for (let layer = ZERO; layer < layersAt(desc, at.level); layer += ONE) {
    const part = stored.subarray(layer * length, (layer + ONE) * length);
    if (part.length === length) {
      slices.push({ level: at.level, layer: at.face + layer, width, height, data: part });
    }
  }
  return slices;
};

const textureSlices = ({ desc, faces }: SliceSource): readonly TextureSlice[] =>
  EffArray.flatten(
    EffArray.flatMap((levels: readonly TextureLevel[], face) =>
      EffArray.map((image: TextureLevel, level) => levelSlices(desc, image, { level, face }))(
        levels,
      ),
    )(faces),
  );

export const whiteSource = ({ desc }: SliceSource): SliceSource => {
  const size = { width: ONE, height: ONE } as const;
  const layers = layersAt(desc, ZERO);
  const data = new Uint8Array(layers * FOUR).fill(BYTE_MAX);
  const white = {
    ...desc,
    ...size,
    format: "rgba8unorm",
    mipmaps: false,
    levels: [],
    data: Option.some(data),
  } as const;
  const face = [{ ...size, data }];
  if (desc.kind === "cube") {
    return { desc: white, faces: EffArray.makeBy(SIX, () => face) };
  }
  return { desc: white, faces: [face] };
};

const isPlaceholder = ({ desc }: SliceSource, slices: readonly TextureSlice[]): boolean =>
  !EffArray.isReadonlyArrayNonEmpty(slices) &&
  desc.width === ONE &&
  desc.height === ONE &&
  desc.format === "rgba8unorm" &&
  desc.kind !== "storage" &&
  desc.kind !== "cube";

export const uploadedSlices = (source: SliceSource): readonly TextureSlice[] => {
  const slices = textureSlices(source);
  if (isPlaceholder(source, slices)) {
    return textureSlices(whiteSource(source));
  }
  return slices;
};
