import { Predicate } from "effect";

import type { BuiltInTone, CustomTone, ToneMappingKind } from "#/types.ts";

export const toneCurve = <Curve>(
  tone: ToneMappingKind,
  builtIn: Readonly<Record<BuiltInTone, Curve>>,
): Curve | CustomTone["curve"] => {
  if (Predicate.isString(tone)) {
    return builtIn[tone];
  }
  return tone.curve;
};
