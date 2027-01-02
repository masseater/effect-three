import { BYTE_MAX, MIDPOINT, STEP, TWO_PI } from "@effect-three/numbers";
import { dataTexture } from "@effect-three/shading/textures";
import { Array as EffArray } from "effect";

/** @hime5 effect-three.post.gtao-noise.magic-square */
const MAGIC = {
  group: { row: 4, column: 4, start: 1 },
  place: { row: 3, column: 4, start: 3 },
} as const;

/** @hime5 effect-three.post.gtao-noise.size */
export const NOISE_SIZE = 5;

/** @hime5 effect-three.post.gtao-noise.blue */
const NOISE_BLUE = 127;

const magicNumber = (row: number, column: number): number => {
  const group =
    (MAGIC.group.row * row + MAGIC.group.column * column + MAGIC.group.start) % NOISE_SIZE;
  const place =
    (MAGIC.place.row * row + MAGIC.place.column * column + MAGIC.place.start) % NOISE_SIZE;
  return NOISE_SIZE * group + place + STEP;
};

const noiseBytes = (): Uint8Array<ArrayBuffer> => {
  const count = NOISE_SIZE * NOISE_SIZE;
  const bytes = EffArray.flatMap((index: number): readonly number[] => {
    const turn = magicNumber(Math.floor(index / NOISE_SIZE), index % NOISE_SIZE);
    const angle = (TWO_PI * turn) / count;
    const red = (Math.cos(angle) * MIDPOINT + MIDPOINT) * BYTE_MAX;
    const green = (Math.sin(angle) * MIDPOINT + MIDPOINT) * BYTE_MAX;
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
