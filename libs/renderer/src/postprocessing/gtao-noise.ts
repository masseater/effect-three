import { BYTE_MAX, FIVE, FOUR, HALF, ONE, THREE, TWO_PI } from "@effect-three/core/numbers";
import { dataTexture } from "@effect-three/shading/textures";
import { Array as EffArray } from "effect";

/** @hime5 effect-three.post.gtao-noise.size */
export const NOISE_SIZE = FIVE;

/** @hime5 effect-three.post.gtao-noise.blue */
const NOISE_BLUE = 127;

const magicNumber = (row: number, column: number): number => {
  const group = (FOUR * row + FOUR * column + ONE) % FIVE;
  const place = (THREE * row + FOUR * column + THREE) % FIVE;
  return FIVE * group + place + ONE;
};

const noiseBytes = (): Uint8Array<ArrayBuffer> => {
  const count = NOISE_SIZE * NOISE_SIZE;
  const bytes = EffArray.flatMap((index: number): readonly number[] => {
    const turn = magicNumber(Math.floor(index / NOISE_SIZE), index % NOISE_SIZE);
    const angle = (TWO_PI * turn) / count;
    const red = (Math.cos(angle) * HALF + HALF) * BYTE_MAX;
    const green = (Math.sin(angle) * HALF + HALF) * BYTE_MAX;
    return [red, green, NOISE_BLUE, BYTE_MAX];
  })(EffArray.makeBy(count, (index) => index));
  return new Uint8Array(bytes);
};

export const gtaoNoiseTexture = (id: string): ReturnType<typeof dataTexture> =>
  dataTexture({
    id,
    width: NOISE_SIZE,
    height: NOISE_SIZE,
    format: "rgba8unorm",
    data: noiseBytes(),
    minFilter: "nearest",
    magFilter: "nearest",
    wrapS: "repeat",
    wrapT: "repeat",
    mipmaps: false,
  });
