import { CUBE_FACES, TWICE, VEC4_SIZE, WHOLE } from "@effect-three/numbers";
import { Array as EffArray } from "effect";

/** @hime5 effect-three.pixel-match.block-side */
const SIDE = 16;

/** @hime5 effect-three.pixel-match.block-levels */
const LEVEL_COUNT = 3;

/** @hime5 effect-three.pixel-match.texel-size */
export const TEXEL_SIZE = { width: SIDE, height: SIDE } as const;

/** @hime5 effect-three.pixel-match.texels */
export const TEXELS = new Uint8Array(SIDE * SIDE * VEC4_SIZE);

/** @hime5 effect-three.pixel-match.block-level */
interface BlockLevel {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array<ArrayBuffer>;
}

/** @hime5 effect-three.pixel-match.block-shape */
interface BlockShape {
  readonly levelCount: number;
  readonly isCubemap: boolean;
  readonly levels: readonly BlockLevel[];
}

const shapeOf = (levelCount: number, isCubemap: boolean): BlockShape => {
  const faces = { true: CUBE_FACES, false: WHOLE } as const;
  const levels = EffArray.makeBy(faces[`${isCubemap}`] * levelCount, (index) => {
    const width = SIDE / TWICE ** (index % levelCount);
    return { width, height: width, data: new Uint8Array(width * width) };
  });
  return { levelCount, isCubemap, levels };
};

/** @hime5 effect-three.pixel-match.block-shapes */
export const BLOCK_SHAPES = {
  flatBlocks: shapeOf(LEVEL_COUNT, false),
  sharpBlocks: shapeOf(WHOLE, false),
  cubeBlocks: shapeOf(LEVEL_COUNT, true),
  faceBlocks: shapeOf(LEVEL_COUNT, false),
} as const;
