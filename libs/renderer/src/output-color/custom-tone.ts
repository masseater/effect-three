import { Predicate } from "effect";

import type { BuiltInTone, CustomTone, ToneMappingKind } from "#/types.ts";

export const customToneMapping = (id: string, curve: CustomTone["curve"]): CustomTone => ({
  id,
  curve,
});

export const toneKey = (tone: ToneMappingKind): string => {
  if (Predicate.isString(tone)) {
    return tone;
  }
  return `custom:${tone.id}`;
};

export const toneCurve = <Curve>(
  tone: ToneMappingKind,
  builtIn: Readonly<Record<BuiltInTone, Curve>>,
): Curve | CustomTone["curve"] => {
  if (Predicate.isString(tone)) {
    return builtIn[tone];
  }
  return tone.curve;
};
