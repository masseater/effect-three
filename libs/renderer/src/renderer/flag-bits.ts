import { ONE, TWO, ZERO } from "@effect-three/core/numbers";
import { Option } from "effect";

const flagBit = (val: number, place: number): number => Math.floor(val / place) % TWO;

const mergeFlagPair = (acc: number, flag: number): number => {
  const limA = Math.max(ZERO, Math.trunc(acc));
  const limB = Math.max(ZERO, Math.trunc(flag));
  const bound = Math.max(limA, limB);
  let out = ZERO;
  for (let place = ONE; place <= bound; place *= TWO) {
    if (flagBit(limA, place) === ONE || flagBit(limB, place) === ONE) {
      out += place;
    }
  }
  return out;
};

export const combineFlags = (flags: readonly number[]): number => {
  let acc = ZERO;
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
