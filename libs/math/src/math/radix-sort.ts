import { BYTE_MOD, LAST_OFFSET, NOTHING, SQUARED, STEP, WORD_BYTES } from "@effect-three/numbers";
import { Array as EffArray } from "effect";

/** @hime5 effect-three.math.radix-sort.largest-key */
const LARGEST_KEY = 4_294_967_295;

/** @hime5 effect-three.math.radix-sort.digit-bits */
const DIGIT_BITS = 8;

export interface RadixSortOptions<Item> {
  readonly key: (item: Item) => number;
  readonly reversed?: boolean;
}

const digitOf = (key: number, pass: number): number =>
  Math.floor(key / SQUARED ** (pass * DIGIT_BITS)) % BYTE_MOD;

const slotStarts = (digits: Readonly<Uint32Array>): Uint32Array => {
  const starts = new Uint32Array(BYTE_MOD);
  for (const digit of digits) {
    if (digit < BYTE_MOD - LAST_OFFSET) {
      starts[digit + STEP] = (starts[digit + STEP] ?? NOTHING) + STEP;
    }
  }
  for (const slot of starts.keys()) {
    starts[slot] = (starts[slot] ?? NOTHING) + (starts[slot - STEP] ?? NOTHING);
  }
  return starts;
};

const spreadByDigit = (
  order: Readonly<Uint32Array>,
  keys: Readonly<Uint32Array>,
  pass: number,
): Uint32Array => {
  const digits = order.map((index) => digitOf(keys[index] ?? NOTHING, pass));
  const starts = slotStarts(digits);
  const next = new Uint32Array(order.length);
  for (const [from, digit] of digits.entries()) {
    const slot = starts[digit] ?? NOTHING;
    next[slot] = order[from] ?? NOTHING;
    starts[digit] = slot + STEP;
  }
  return next;
};

export const radixSort = <Item>(
  items: readonly Item[],
  { key, reversed = false }: RadixSortOptions<Item>,
): readonly Item[] => {
  const rising = Uint32Array.from(items, key);
  const keys = rising.map((value) => Math.abs(Number(reversed) * LARGEST_KEY - value));
  let order: Uint32Array = Uint32Array.from(keys.keys());
  for (let pass = 0; pass < WORD_BYTES; pass += STEP) {
    order = spreadByDigit(order, keys, pass);
  }
  return EffArray.flatMap((index: number) => items.slice(index, index + STEP))([...order]);
};
