import { Predicate } from "effect";

import type { TslBuiltinName } from "./ast.ts";

export const builtinTargetName = (name: TslBuiltinName, key?: string): string => {
  if (Predicate.isNotUndefined(key) && key !== "") {
    return `tsl_${name}_${key}`;
  }
  return `tsl_${name}`;
};
