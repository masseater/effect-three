import { emitGlslMaterialExpr, emitWgslExpr } from "@effect-three/tsl/tsl";
import { Predicate } from "effect";

import type { TslAstRef, TslHookInput } from "#/types.ts";

/** @hime5 effect-three.materials.tsl-hook.normalized */
export type NormalizedTslHook =
  | { readonly kind: "raw"; readonly code: string }
  | {
      readonly kind: "ast";
      readonly ast: TslAstRef;
      readonly wgsl: string;
      readonly glsl: string;
    };

const extractHookAst = (hook: Exclude<TslHookInput, string>): TslAstRef => {
  if ("op" in hook) {
    return hook;
  }
  return hook.ast;
};

export const normalizeTslHook = (hook: TslHookInput): NormalizedTslHook => {
  if (Predicate.isString(hook)) {
    return { kind: "raw", code: hook };
  }
  const ast = extractHookAst(hook);
  return {
    kind: "ast",
    ast,
    wgsl: emitWgslExpr(ast),
    glsl: emitGlslMaterialExpr(ast),
  };
};
