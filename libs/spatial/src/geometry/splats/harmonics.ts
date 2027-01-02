import { MIDPOINT, NOTHING, VEC3_SIZE, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Option, pipe, Record as EffRecord } from "effect";

import type { BufferAttribute, BufferGeometry } from "#/types.ts";

/** @hime5 effect-three.geometry.splats.harmonics-band */
interface HarmonicsBand {
  readonly components: number;
  readonly words: number;
}

/** @hime5 effect-three.geometry.splats.packed-band */
interface PackedBand {
  readonly packed: Uint32Array;
  readonly bytes: Uint8ClampedArray;
}

/** @hime5 effect-three.geometry.splats.constant-basis */
const CONSTANT_BASIS = 0.2820947917738781;

/** @hime5 effect-three.geometry.splats.neutral-byte */
const NEUTRAL_BYTE = 128;

/** @hime5 effect-three.geometry.splats.bands */
const BANDS = {
  0: { components: 0, words: 0 },
  1: { components: 9, words: 3 },
  2: { components: 15, words: 4 },
  3: { components: 21, words: 6 },
} as const;

type HarmonicsDegree = keyof typeof BANDS;

/** @hime5 effect-three.geometry.splats.degrees */
const DEGREES = Object.freeze([
  { degree: 1, name: "sphericalHarmonics1" },
  { degree: 2, name: "sphericalHarmonics2" },
  { degree: 3, name: "sphericalHarmonics3" },
] as const);

export const harmonicsBand = (degree: HarmonicsDegree): HarmonicsBand => BANDS[degree];

export const colorFromHarmonics = (coefficient: number): number =>
  coefficient * CONSTANT_BASIS + MIDPOINT;

export const harmonicsFromColor = (color: number): number => (color - MIDPOINT) / CONSTANT_BASIS;

export const createPackedHarmonics = (count: number, degree: HarmonicsDegree): PackedBand => {
  const packed = new Uint32Array(count * BANDS[degree].words);
  const bytes = new Uint8ClampedArray(packed.buffer).fill(NEUTRAL_BYTE);
  return { packed, bytes };
};

const isBandOf = (attribute: BufferAttribute, degree: HarmonicsDegree, count: number): boolean =>
  attribute.itemSize === BANDS[degree].words &&
  attribute.array instanceof Uint32Array &&
  attribute.array.length === count * attribute.itemSize;

export const splatHarmonicsDegree = ({
  attributes,
}: Pick<BufferGeometry, "attributes">): Option.Option<number> => {
  const count = Option.match(EffRecord.get(attributes, "position"), {
    onNone: () => NOTHING,
    onSome: ({ array }) => array.length / VEC3_SIZE,
  });
  const held = EffArray.map(({ name }: (typeof DEGREES)[number]) =>
    EffRecord.get(attributes, name),
  )(DEGREES);
  const filled = pipe(held, EffArray.takeWhile(Option.isSome)).length;
  const isSound = pipe(
    DEGREES,
    EffArray.every(({ degree, name }) =>
      Option.match(EffRecord.get(attributes, name), {
        onNone: () => degree > filled,
        onSome: (attribute) => degree <= filled && isBandOf(attribute, degree, count),
      }),
    ),
  );
  return Option.some(filled).pipe(Option.filter(() => isSound));
};

export const sigmoid = (value: number): number => WHOLE / (WHOLE + Math.exp(-value));
