import { BYTE_MOD, HALF, ONE, SIXTEEN, TWO, ZERO } from "@effect-three/core/numbers";
import { Array as EffArray, String as Str } from "effect";

/** @hime5 effect-three.math.random.word */
const WORD = { bits: 32, size: 4_294_967_296 } as const;

/** @hime5 effect-three.math.random.mulberry */
const MULBERRY = { step: 1_831_565_813, first: 15, second: 7, third: 14, odd: 61 } as const;

/** @hime5 effect-three.math.random.uuid */
const UUID = {
  bytes: 16,
  version: { index: 6, mark: 64, keep: 16 },
  variant: { index: 8, mark: 128, keep: 64 },
} as const;

/** @hime5 effect-three.math.random.uuid-layout */
const UUID_LAYOUT = /^(?<time>.{8})(?<middle>.{4})(?<version>.{4})(?<clock>.{4})(?<node>.{12})$/u;

const toWord = (value: number): number => ((value % WORD.size) + WORD.size) % WORD.size;

const exclusiveOr = (first: number, second: number): number => {
  let result = ZERO;
  let place = ONE;
  for (let bit = ZERO; bit < WORD.bits; bit += ONE) {
    if (Math.floor(first / place) % TWO !== Math.floor(second / place) % TWO) {
      result += place;
    }
    place *= TWO;
  }
  return result;
};

const inclusiveOr = (first: number, second: number): number =>
  (first + second + exclusiveOr(first, second)) * HALF;

const foldDown = (value: number, shift: number): number =>
  exclusiveOr(value, Math.floor(value / TWO ** shift));

const multiplyWords = (first: number, second: number): number => toWord(Math.imul(first, second));

const mulberry = (seed: number): number => {
  const mixed = multiplyWords(foldDown(seed, MULBERRY.first), inclusiveOr(seed, ONE));
  const product = multiplyWords(foldDown(mixed, MULBERRY.second), inclusiveOr(mixed, MULBERRY.odd));
  return foldDown(exclusiveOr(mixed, toWord(mixed + product)), MULBERRY.third) / WORD.size;
};

export const createSeededRandom = (seed: number): (() => number) => {
  let state = toWord(Math.trunc(seed));
  return () => {
    state = toWord(state + MULBERRY.step);
    return mulberry(state);
  };
};

export const randFloat = (low: number, high: number, random: () => number): number =>
  low + random() * (high - low);

export const randFloatSpread = (range: number, random: () => number): number =>
  range * (HALF - random());

export const randInt = (low: number, high: number, random: () => number): number =>
  low + Math.floor(random() * (high - low + ONE));

const markByte = (byte: number, index: number): number => {
  for (const { index: marked, mark, keep } of [UUID.version, UUID.variant]) {
    if (index === marked) {
      return mark + (byte % keep);
    }
  }
  return byte;
};

export const createUuid = (random: () => number): string => {
  const digits = EffArray.makeBy(UUID.bytes, (index) => {
    const byte = markByte(Math.floor(random() * BYTE_MOD), index);
    return Str.padStart(TWO, "0")(byte.toString(SIXTEEN));
  });
  return Str.replace(
    UUID_LAYOUT,
    "$<time>-$<middle>-$<version>-$<clock>-$<node>",
  )(EffArray.join("")(digits));
};
