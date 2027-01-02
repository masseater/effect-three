import { NOTHING, PAIR_SIZE, TWICE, WHOLE } from "@effect-three/numbers";
import { Option } from "effect";

const flagBit = (val: number, place: number): number => Math.floor(val / place) % PAIR_SIZE;

const mergeFlagPair = (acc: number, flag: number): number => {
  const limA = Math.max(NOTHING, Math.trunc(acc));
  const limB = Math.max(NOTHING, Math.trunc(flag));
  const bound = Math.max(limA, limB);
  let out = 0;
  for (let place = 1; place <= bound; place *= TWICE) {
    if (flagBit(limA, place) === WHOLE || flagBit(limB, place) === WHOLE) {
      out += place;
    }
  }
  return out;
};

export const combineFlags = (flags: readonly number[]): number => {
  let acc = 0;
  for (const flag of flags) {
    acc = mergeFlagPair(acc, flag);
  }
  return acc;
};

export const matchesCachedViewportSpec = <
  TFormat extends string,
  TSlot extends Readonly<{ width: number; height: number; format: TFormat }>,
>(
  current: Option.Option<TSlot>,
  spec: Readonly<{ width: number; height: number; format: TFormat }>,
): boolean =>
  Option.isSome(current) &&
  current.value.width === spec.width &&
  current.value.height === spec.height &&
  current.value.format === spec.format;
