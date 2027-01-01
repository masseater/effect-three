import { ZERO } from "@effect-three/core/numbers";
import { Option, Predicate } from "effect";

import type { TslIntScalarTag, TslTypeTag } from "#/types.ts";

import { exprOf, intNode, varRefNode } from "./ast.ts";
import type { Expr, TslAst, TslStatement } from "./ast.ts";
import { coerceAst, isExprInput } from "./coerce.ts";
import type { TslInput } from "./coerce.ts";
import type { TslExpr, TslIfHandle } from "./fluent-types.ts";
import { createFluentExpr, tslExpr } from "./fluent.ts";
import {
  defaultBuildContext,
  extractExprDeps,
  hasActiveScope,
  hoistExprDependencies,
  nextLocalName,
  popScopeFrame,
  pushScopeFrame,
  recordIfBranch,
  recordObjectUpdates,
  recordOnObjectUpdate,
  recordStatement,
  recordStatements,
} from "./scope-state.ts";
import type { IfBranchSlot, TslBuildContext, TslObjectUpdateCallback } from "./scope-state.ts";
import { astTypeOf } from "./shared.ts";

const runCapturedBlock = (
  body: () => void,
): Readonly<{
  statements: readonly TslStatement[];
  onObjectUpdates: readonly TslObjectUpdateCallback[];
}> => {
  pushScopeFrame();
  try {
    body();
    return popScopeFrame();
  } catch (error) {
    popScopeFrame();
    throw error;
  }
};

const attachNestedElseIf = (
  slot: IfBranchSlot,
  condAst: TslAst,
  thenBody: readonly TslStatement[],
): TslIfHandle => {
  let nestedElse: readonly TslStatement[] = [];
  const buildNested = (): Extract<TslStatement, { readonly kind: "if" }> => ({
    kind: "if",
    cond: condAst,
    thenBody,
    elseBody: nestedElse,
  });
  slot.attachElse([buildNested()]);
  const childSlot: IfBranchSlot = {
    attachElse: (moreElse: readonly TslStatement[]): void => {
      nestedElse = moreElse;
      slot.attachElse([buildNested()]);
    },
  };
  const handle: TslIfHandle = {
    Else: (elseBody: () => void): TslIfHandle => {
      const captured = runCapturedBlock(elseBody);
      recordObjectUpdates(captured.onObjectUpdates);
      childSlot.attachElse(captured.statements);
      return handle;
    },
    ElseIf: (nextCond: TslInput, nextBody: () => void): TslIfHandle => {
      const captured = runCapturedBlock(nextBody);
      recordObjectUpdates(captured.onObjectUpdates);
      return attachNestedElseIf(childSlot, coerceAst(nextCond, "bool"), captured.statements);
    },
  };
  return handle;
};

const makeIfHandle = (slot: IfBranchSlot): TslIfHandle => {
  const handle: TslIfHandle = {
    Else: (elseBody: () => void): TslIfHandle => {
      const captured = runCapturedBlock(elseBody);
      recordObjectUpdates(captured.onObjectUpdates);
      slot.attachElse(captured.statements);
      return handle;
    },
    ElseIf: (cond: TslInput, thenBody: () => void): TslIfHandle => {
      const captured = runCapturedBlock(thenBody);
      recordObjectUpdates(captured.onObjectUpdates);
      return attachNestedElseIf(slot, coerceAst(cond, "bool"), captured.statements);
    },
  };
  return handle;
};

export const tslIf = (cond: TslInput, thenBody: () => void): TslIfHandle => {
  const captured = runCapturedBlock(thenBody);
  recordObjectUpdates(captured.onObjectUpdates);
  const { slot } = recordIfBranch(coerceAst(cond, "bool"), captured.statements);
  return makeIfHandle(slot);
};

/** @hime5 effect-three.tsl.scope.loop-spec */
interface TslLoopSpec {
  readonly start?: TslInput;
  readonly end: TslInput;
  readonly name?: string;
}

/** @hime5 effect-three.tsl.scope.loop-ctx */
interface TslLoopContext {
  readonly index: TslExpr<TslIntScalarTag>;
}

const buildStaticLoop = (
  count: number,
  body: (ctx: TslLoopContext) => void,
): Extract<TslStatement, { readonly kind: "loop" }> => {
  const indexName = nextLocalName("tsl_idx");
  const idxExpr = tslExpr(varRefNode("int", indexName));
  const captured = runCapturedBlock(() => {
    body({ index: idxExpr });
  });
  recordObjectUpdates(captured.onObjectUpdates);
  return {
    kind: "loop",
    count: Math.max(ZERO, Math.trunc(count)),
    indexName,
    body: captured.statements,
  };
};

const resolveLoopName = (explicit?: string): string => {
  if (Predicate.isNotUndefined(explicit) && explicit !== "") {
    return explicit;
  }
  return nextLocalName("tsl_idx");
};

const resolveLoopStart = (
  start?: TslInput,
): Readonly<{ startAst: TslAst; idxTag: TslIntScalarTag }> => {
  let startAst: TslAst = intNode(ZERO).ast;
  if (Predicate.isNotUndefined(start)) {
    startAst = coerceAst(start, "int");
  }
  let idxTag: TslIntScalarTag = "int";
  if (astTypeOf(startAst) === "uint") {
    idxTag = "uint";
  }
  return { startAst, idxTag };
};

const buildDynamicLoop = (
  spec: TslLoopSpec,
  body: (ctx: TslLoopContext) => void,
): Extract<TslStatement, { readonly kind: "loop" }> => {
  const indexName = resolveLoopName(spec.name);
  const { startAst, idxTag } = resolveLoopStart(spec.start);
  const endAst = coerceAst(spec.end, idxTag);
  const idxExpr = tslExpr(varRefNode(idxTag, indexName));
  const captured = runCapturedBlock(() => {
    body({ index: idxExpr });
  });
  recordObjectUpdates(captured.onObjectUpdates);
  return {
    kind: "loop",
    count: ZERO,
    indexName,
    body: captured.statements,
    start: startAst,
    end: endAst,
  };
};

export const tslLoop = (spec: number | TslLoopSpec, body: (ctx: TslLoopContext) => void): void => {
  if (Predicate.isNumber(spec)) {
    recordStatement(buildStaticLoop(spec, body));
    return;
  }
  recordStatement(buildDynamicLoop(spec, body));
};

export const tslBreak = (): void => {
  recordStatement({ kind: "break" });
};

export const tslDiscard = (): void => {
  recordStatement({ kind: "discard" });
};

export const tslOnObjectUpdate = (
  onUpdate: TslObjectUpdateCallback,
): Readonly<{ kind: "on-object-update"; onUpdate: TslObjectUpdateCallback }> => {
  recordOnObjectUpdate(onUpdate);
  return { kind: "on-object-update", onUpdate };
};

export const tslInline = <TTag extends TslTypeTag>(expr: Expr<TTag>): TslExpr<TTag> => {
  const { statements, onObjectUpdates } = extractExprDeps(expr);
  recordStatements(statements ?? []);
  recordObjectUpdates(onObjectUpdates ?? []);
  return tslExpr(exprOf(expr.type, expr.ast));
};

const finalizeFnResult = (
  resultOpt: Option.Option<unknown>,
  captured: Readonly<{
    statements: readonly TslStatement[];
    onObjectUpdates: readonly TslObjectUpdateCallback[];
  }>,
): TslExpr<TslTypeTag> => {
  if (hasActiveScope()) {
    recordStatements(captured.statements);
    recordObjectUpdates(captured.onObjectUpdates);
  }
  if (Option.isSome(resultOpt) && isExprInput(resultOpt.value)) {
    return createFluentExpr(exprOf(resultOpt.value.type, resultOpt.value.ast), {
      statements: captured.statements,
      onObjectUpdates: captured.onObjectUpdates,
    });
  }
  return createFluentExpr(exprOf("void", { op: "literal", type: "void", values: [] }), {
    statements: captured.statements,
    onObjectUpdates: captured.onObjectUpdates,
  });
};

export const tslFn = (
  body: (ctx: TslBuildContext) => unknown,
): ((ctx?: TslBuildContext) => TslExpr<TslTypeTag>) => {
  const invoke = (ctx?: TslBuildContext): TslExpr<TslTypeTag> => {
    let resultOpt: Option.Option<unknown> = Option.none();
    const resolvedCtx = ctx ?? defaultBuildContext();
    const captured = runCapturedBlock(() => {
      const value = body(resolvedCtx);
      hoistExprDependencies(value);
      resultOpt = Option.some(value);
    });
    return finalizeFnResult(resultOpt, captured);
  };
  return invoke;
};
