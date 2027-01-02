import {
  BYTE_MAX,
  CUBE_FACES,
  NOTHING,
  SQUARED,
  STEP,
  VEC4_SIZE,
  WHOLE,
} from "@effect-three/numbers";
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
  return EffArray.makeBy(CUBE_FACES, (face) => faceLevels[face] ?? wholeLevels(input, faces[face]));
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
  let count = 0;
  for (const levels of faces) {
    count = Math.max(count, levels.length);
  }
  return count;
};

export const hasGivenLevels = ({ desc, faces }: SliceSource): boolean =>
  EffArray.isReadonlyArrayNonEmpty(desc.levels) || givenLevelCount({ desc, faces }) > WHOLE;

const layersAt = (desc: TextureDescriptor, level: number): number => {
  if (desc.kind === "3d") {
    return Math.max(WHOLE, Math.floor(desc.depth / SQUARED ** level));
  }
  if (desc.kind === "array") {
    return Math.max(WHOLE, Math.trunc(desc.depth));
  }
  return WHOLE;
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
  for (let layer = 0; layer < layersAt(desc, at.level); layer += STEP) {
    const part = stored.subarray(layer * length, (layer + STEP) * length);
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
  const size = { width: 1, height: 1 } as const;
  const layers = layersAt(desc, NOTHING);
  const data = new Uint8Array(layers * VEC4_SIZE).fill(BYTE_MAX);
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
    return { desc: white, faces: EffArray.makeBy(CUBE_FACES, () => face) };
  }
  return { desc: white, faces: [face] };
};

const isPlaceholder = ({ desc }: SliceSource, slices: readonly TextureSlice[]): boolean =>
  !EffArray.isReadonlyArrayNonEmpty(slices) &&
  desc.width === WHOLE &&
  desc.height === WHOLE &&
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
