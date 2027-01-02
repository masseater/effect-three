import { Predicate } from "effect";

import type { ToneMappingKind } from "#/types.ts";

export const toneKey = (tone: ToneMappingKind): string => {
  if (Predicate.isString(tone)) {
    return tone;
  }
  return `custom:${tone.id}`;
};
